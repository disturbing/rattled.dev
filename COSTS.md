# What does it cost to index open source projects?

**Estimate for the two launch projects: $0 in additional usage charges**
within the shared free allowances. The domain registration and any existing
paid plan are separate. Review account-wide usage as traffic grows.

## Scheduled Worker

Every successful refresh writes one KV key per project, even for unchanged
commits, because the card displays the last successful index time.
With two projects every six hours, that's 8 writes per day or 240 per 30 days.
One page visit normally reads two keys (HTML and SVG), while a direct image
or JSON request reads one. Static CSS and JavaScript also invoke the Worker.
A cached browser response can avoid a request. KV cache hits still count as reads.

| Interval | Writes/project/day | Writes/day for 2 | Projects at the write limit alone |
| --- | ---: | ---: | ---: |
| 15 minutes | 96 | 192 | 10 |
| Hourly | 24 | 48 | 41 |
| 6 hours | 4 | 8 | 250 |
| Daily | 1 | 2 | 1,000 |

These are **write-only ceilings**. [KV Free](https://developers.cloudflare.com/kv/platform/pricing/)
includes 1,000 writes and 100,000 reads daily, with 1 GB stored.
[Workers Free](https://developers.cloudflare.com/workers/platform/limits/) allows
100,000 requests/day, 10 ms CPU per invocation and 50 subrequests per invocation.
The [paid plan](https://developers.cloudflare.com/workers/platform/pricing/) starts
at $5 per account per month. No upgrade is required for this setup.

The first constraint for polling is often subrequests. An ordinary Markdown
project takes a commit lookup, a raw file fetch, a release lookup and a KV write.
A preview fallback adds two fetches. Rattle uses one commit lookup, one
`roadmap.json` fetch, a release lookup and one KV write. The two projects take
eight subrequests per tick, or ten with the preview fallback. When the Rattle
index returns HTTP 404, the legacy reader adds a directory listing and one
raw fetch per goal crate. Release summaries share the existing KV value and add no
reads or writes. Even 13 ordinary Markdown projects
would exceed 50 in one invocation. Stay below the cap and monitor CPU and failures.
CPU is close to its limit too. In local workerd on a busy Mac, a refresh of the two projects took about 24 ms
in a new isolate and 7 ms after that. The first page of a new isolate took about 11 ms, and later ones 2 ms. Those numbers include
workerd itself and count differently from Cloudflare's, so check CPU time in the dashboard. The Worker's size is 228 KiB
compressed, of the 3 MB that Workers Free allows.
The [GitHub REST API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)
also limits anonymous callers to 60 requests/hour per IP. Shared egress can
exhaust that budget. Raw file downloads are additional traffic.

## GitHub Actions

[Standard GitHub-hosted runners for public repos](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
are free. The [manual workflow](.github/workflows/index.yml) runs the same
indexer and bulk uploads KV values. It avoids the scheduled Worker's CPU and
subrequest limits. KV charges, read traffic and GitHub throttling still apply.
If any goals source fails, the batch stops before upload.

To switch schedulers, set the repository variable `CLOUDFLARE_ACCOUNT_ID`
and secret `CLOUDFLARE_API_TOKEN` for KV writes in the target account.
Run **Refresh roadmaps** manually on main, verify the timestamps, then add
`schedule: [{ cron: '17 */6 * * *' }]` under `on` and set the Worker crons to
`[]` before redeploying. Avoid running both schedules. For this small directory,
Cloudflare cron avoids storing a deployment credential in GitHub.

For high image traffic, another option is to publish prebuilt SVG and JSON
as [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/).
Static requests are free and unlimited. That approach needs a deployment on
every refresh and currently allows 20,000 files per free Worker version.
