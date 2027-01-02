# Rattled roadmaps

[![Test](https://github.com/disturbing/rattled.dev/actions/workflows/test.yml/badge.svg)](https://github.com/disturbing/rattled.dev/actions/workflows/test.yml)

Turn a public GitHub project's goals into a cached SVG for its README.
[Browse projects](https://roadmap.rattled.dev) · [File format](FORMAT.md) · [Costs and limits](COSTS.md)

[![Rattled project roadmap](https://roadmap.rattled.dev/disturbing/Rattled.svg)](https://roadmap.rattled.dev/disturbing/Rattled)

## Embed a roadmap

Choose a project and click **Copy Markdown** or paste this example.

```md
[![Rattled roadmap](https://roadmap.rattled.dev/disturbing/Rattled.svg)](https://roadmap.rattled.dev/disturbing/Rattled)
```

| Path | Result |
| --- | --- |
| [/{owner}/{repo}](https://roadmap.rattled.dev/disturbing/Rattled) | Project page, task links and embed code |
| [/{owner}/{repo}.svg](https://roadmap.rattled.dev/disturbing/Rattled.svg) | A snapshot of up to 12 goals |
| [/{owner}/{repo}.json](https://roadmap.rattled.dev/disturbing/Rattled.json) | Full index with commit SHA and UTC timestamp |

Existing embeds at `/disturbing/rattle` and `/disturbing/rattled` use the same snapshot as `/disturbing/Rattled`.

## Customize your image

Open the [image builder](https://roadmap.rattled.dev/disturbing/rattle-cloudflare?view=progress).
Choose a layout and check the options you want. Copy Markdown includes the
same settings on the image and its link. No account or saved preferences required.

| Layout | Example | What it shows |
| --- | --- | --- |
| Checklist | [Grouped goals](https://roadmap.rattled.dev/disturbing/rattle-cloudflare.svg?group=1) | Status per goal and optional section totals |
| Progress by area | [Area counters](https://roadmap.rattled.dev/disturbing/rattle-cloudflare.svg?view=progress) | A row per area with the first unfinished goal and an overall count |
| Timeline | [Stages](https://roadmap.rattled.dev/disturbing/rattle-cloudflare.svg?view=timeline) | Goals arranged by phase, with empty stages omitted |

**Recent releases** shows the latest version, title and publication date in
one row by default. Select [Last 3](https://roadmap.rattled.dev/disturbing/rattle-cloudflare?view=progress&releases=3)
for up to three rows or [Off](https://roadmap.rattled.dev/disturbing/rattle-cloudflare?releases=0)
for goals alone. For a short update, [hide completed goals](https://roadmap.rattled.dev/disturbing/rattle-cloudflare?releases=3&hideDone=1).
Switching projects keeps the image settings.

Combine `group=1`, `top=10`, `hideDone=1` and `tasks=0` on either the page or
the SVG URL. For example, [the first ten unfinished goals by area](https://roadmap.rattled.dev/disturbing/rattle-cloudflare?group=1&top=10&hideDone=1).
These settings only change presentation. The JSON stays complete.

The default SVG is stored alongside the snapshot. Custom SVGs render from the
same cached data with five-minute HTTP caching. Customizing an image never
calls GitHub or writes a KV key. The area counters and phases take inspiration
from the [Rattle Foundation README](https://github.com/rattle-foundation/rattle#roadmap).

## Add a project

1. Publish [GOALS.md](FORMAT.md) or a [generated Rattle roadmap](FORMAT.md#rattle-source-index) on your public repository’s default branch.
2. Add an entry to [src/projects.rs](src/projects.rs), such as `Project { repo: "owner/name", ..PROJECT }`.
3. Run the tests and check the preview locally. Open a PR linking the goals and your project’s open source license.

A maintainer reviews the source and deploys the updated list. No GitHub app, webhook or Cloudflare account is needed to embed a registered project. Unknown projects return 404. The hosted service has a [small polling budget](COSTS.md).

## How refresh works

A Cloudflare Cron Trigger runs at 00:17, 06:17, 12:17 and 18:17 UTC.
The Worker resolves the default branch to a commit, reads the goals at that SHA
and stores the JSON and rendered SVG together in one KV value per project.
Rattled provides a compiler-generated `roadmap.json`. Each part links to its
package declaration at the indexed commit. An empty index clears completed
work from the card. Only a missing index (HTTP 404) selects the older goal
crates. The Cloudflare integration can use a preview branch while its first GOALS.md is awaiting merge.
The default branch takes precedence as soon as the file appears.

Each refresh checks the first five entries in GitHub Releases. The indexer
skips drafts, prefers stable releases and labels prereleases as previews when
there are no stable matches. It sorts by publication date and saves up to three
summaries in `releases`. Titles fall back to a line of release notes. A project
can set `release_prefix` to filter tags, as Rattled does for toolchains. If the
feed is empty or unavailable, the image shows goals alone.

Readers never trigger GitHub requests. The Worker caches KV reads and sends a
five-minute browser cache lifetime. GitHub's image proxy can add delay.
If a goals source fails, the scheduled event reports failure and keeps that project's
previous snapshot. Other projects still refresh. Before the first success,
the project returns 503. Check the timestamp on the card for freshness.

## Local development

The Worker is [src/main.rs](src/main.rs), in [Rattle](https://github.com/disturbing/rattle), and is built with
[rattle-cloudflare](https://github.com/disturbing/rattle-cloudflare). Use Node.js 22.19 or later on a
[system that its compiler runs on](https://github.com/disturbing/rattle-cloudflare#quickstart).
The first build downloads the compiler. The tests run the Worker in local workerd with a made-up GitHub.

```sh
npm ci
npm test
npm run deploy:check
npm run dev
```

[test/same.test.mjs](test/same.test.mjs) also runs the last JavaScript version of this Worker, from git, and checks that
both store and answer the same bytes, apart from the difference that it names. `SEED=7 ROUNDS=1000 npm test` tries other inputs.
[src/entry.mjs](src/entry.mjs) is the only JavaScript in the Worker besides the host of rattle-cloudflare: it gives each
request to GitHub 15 seconds and refuses redirects.

Trigger one local sync in another terminal, adjusting the port to Wrangler's URL.
This reads public GitHub files and writes only to local KV.

```sh
curl 'http://localhost:8787/cdn-cgi/handler/scheduled'
open http://localhost:8787/  # or visit in your browser
```

To inspect the bulk KV payload without writing to KV, run `npm run --silent index`. It builds the Worker
and runs its cron handler once in local workerd, on a KV namespace in memory.

### What is proved

`npm run check` proves that the Worker's Rattle source never panics and has no undefined behavior, whatever a request, KV or
GitHub gives it, under the assumptions that it prints. It is optional, needs an Apple silicon Mac or x86-64 Linux and about 3 GB for the [recorded proofs](https://github.com/disturbing/rattle-cloudflare/blob/v0.27.0/docs/guide.md#check-your-worker),
and CI doesn't run it. It does not cover the WebAssembly that is deployed, src/entry.mjs, the JavaScript host or Cloudflare. It
does not say that the pages, images or snapshots are right: that is what the tests are for.

## Self-host

Create a namespace with `npx wrangler kv namespace create roadmap-snapshots`.
Replace the binding ID and custom domain in [wrangler.jsonc](wrangler.jsonc) with
your own. Adjust the branding in [src/render.rs](src/render.rs) and
[src/page.rs](src/page.rs), then run `npm run deploy`.
To seed the namespace before the first cron tick, run the following from the checkout.

```sh
node src/index-local.mjs > .wrangler/snapshots.json &&
  npx wrangler kv bulk put .wrangler/snapshots.json --binding SNAPSHOTS --remote
```

The [optional Action](.github/workflows/index.yml) can replace the cron.
See [setup and tradeoffs](COSTS.md#github-actions).

[Apache 2.0](LICENSE)
