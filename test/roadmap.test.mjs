import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdown, rattle } from '../src/goals.mjs';
import { snapshot, recentReleases } from '../src/github.mjs';
import { projects } from '../src/projects.mjs';
import { summary, svg } from '../src/render.mjs';
import worker, { refresh } from '../src/worker.mjs';

const sha = 'a'.repeat(40), branch = 'b'.repeat(40);
const now = () => new Date('2026-12-19T01:23:45Z');
const fixture = [
  '# Goals', '## G-007: Parse <status> & labels', '- status: open',
  '- [ ] document', '- [x] implement',
  '~~~', '## G-002: ignore this', '- status: open', '~~~',
  '## G-001: Ship', '- status: done',
].join('\r\n');

function mock(routes) {
  return async (url, options) => {
    assert.equal(options.redirect, 'manual');
    const path = new URL(url).pathname + new URL(url).search;
    assert.ok(Object.hasOwn(routes, path), path);
    const value = routes[path];
    return typeof value === 'number' ? new Response(null, { status: value }) : new Response(value);
  };
}

test('Markdown preserves priority, counts checkboxes and skips examples', () => {
  const goals = markdown(fixture);
  assert.deepEqual(goals.map(g => [g.id, g.status]), [['G-007', 'open'], ['G-001', 'done']]);
  assert.deepEqual(goals[0].tasks.map(t => t.done), [false, true]);
  assert.equal(summary({ goals, format: 'markdown' }), '1 of 2 goals done  ·  1 open task');
  for (const invalid of ['', fixture + '\n' + fixture, fixture.replace('open', 'typo'), '## G-001: Missing']) {
    assert.throws(() => markdown(invalid));
  }
});

test('native goals accept literal lists with comments and reject computed or ambiguous parts', () => {
  const parse = list => rattle('arm64_branches', 'rattle_library(\n  unproved = ' + list + ',\n)');
  assert.deepEqual(parse('["a", # pending\n "b",]').tasks.map(t => t.title), ['a', 'b']);
  assert.equal(parse('[]').status, 'done');
  for (const invalid of ['OTHER', '["x"] + MORE', '["x", "x"]', '["../outside"]', '[fn()]']) {
    assert.throws(() => parse(invalid));
  }
});

test('a single revision supplies all native goals regardless of directory order', async () => {
  const result = await snapshot(projects[0], now, mock({
    '/repos/disturbing/Rattled/commits/HEAD': sha,
    ['/repos/disturbing/Rattled/contents/rattle/goals?ref=' + sha]: JSON.stringify([
      { type: 'dir', name: 'windows' }, { type: 'file', name: 'README.md' }, { type: 'dir', name: 'edit_cycle' },
    ]),
    ['/disturbing/Rattled/' + sha + '/rattle/goals/edit_cycle/BUILD.bazel']: 'unproved = ["latency", "traits"],',
    ['/disturbing/Rattled/' + sha + '/rattle/goals/windows/BUILD.bazel']: 'unproved = ["older"],',
  }));
  assert.deepEqual(result.goals.map(g => g.title), ['Edit cycle', 'Windows']);
  assert.equal(summary(result), '2 goals  ·  3 open tasks');
  assert.equal(result.indexedAt, now().toISOString());
  assert.match(svg(result), /2026-12-19 01:23 UTC/);
});

const head = '/repos/disturbing/rattle-cloudflare/commits/HEAD';
const file = '/disturbing/rattle-cloudflare/' + sha + '/GOALS.md';
const project = projects[1];
const feed = '/repos/' + project.repo + '/releases?per_page=5';

test('preview is only used on a missing file, default branch wins once merged', async () => {
  const data = await snapshot(project, now, mock({
    [head]: sha, [file]: 404, [head.replace('HEAD', project.preview)]: branch, [file.replace(sha, branch)]: fixture,
  }));
  assert.equal(data.sha, branch);
  assert.equal(data.ref, project.preview);
  assert.equal((await snapshot(project, now, mock({ [head]: sha, [file]: fixture }))).ref, 'HEAD');
});

test('a failed refresh never replaces the last good image', async () => {
  let value;
  const store = { put(key, batch) { assert.equal(key, project.repo); value = batch; } };
  const run = source => refresh(store, project, now, mock({ [head]: sha, [file]: source, [feed]: '[]' }));
  await run(fixture);
  const previous = value;
  assert.match(JSON.parse(value).image, /Parse &lt;status&gt; &amp; labels/);
  for (const failure of [302, 429, 500, 'not goals', 'x'.repeat(131073)]) {
    await assert.rejects(run(failure));
    assert.equal(value, previous);
  }
});

test('only configured GET and HEAD paths can access stored data, with escaped SVG and HTML', async () => {
  const data = await snapshot(project, now, mock({ [head]: sha, [file]: fixture }));
  const cached = { data, image: svg(data) };
  let reads = 0;
  const env = { SNAPSHOTS: { get(key) { reads++; return key === project.repo ? cached : null; } } };
  const call = (path, method = 'GET') => worker.fetch(new Request('https://example.org/' + path, { method }), env);
  assert.equal((await call('unlisted/repo.svg')).status, 404);
  assert.equal((await call(project.repo, 'POST')).status, 405);
  assert.equal(reads, 0);
  assert.equal((await call(projects[0].repo)).status, 503);
  const image = await call(project.repo + '.svg');
  assert.match(image.headers.get('content-type'), /image\/svg\+xml/);
  assert.match(image.headers.get('cache-control'), /max-age=300/);
  assert.equal(await image.text(), cached.image);
  assert.deepEqual(await (await call(project.repo + '.json')).json(), data);
  const html = await (await call(project.repo)).text();
  assert.match(html, /Parse &lt;status&gt; &amp; labels/);
  assert.doesNotMatch(html, /<status>/);
  assert.equal(await (await call(project.repo, 'HEAD')).text(), '');
});

const grouped = [
  '## G-001: Read <files>', '- status: open', '- group: A & B', '- stage: later', '- [x] One', '- [ ] Two',
  '## G-002: Verify', '- status: done', '- group: A & B',
  '## G-003: Publish', '- status: active', '- group: Delivery',
  '## G-004: Announce', '- status: open', '- stage: next', '- group: Delivery',
].join('\n');

async function view(query, source = grouped, ext = '.svg') {
  const data = await snapshot(project, now, mock({ [head]: sha, [file]: source }));
  const request = new Request('https://example.org/' + project.repo + ext + '?' + query);
  return (await worker.fetch(request, { SNAPSHOTS: { get: () => ({ data, image: svg(data) }) } })).text();
}

test('area counters preserve full denominators and escape labels even when hiding completed rows', async () => {
  const image = await view('view=progress&hideDone=1');
  assert.match(image, /A &amp; B/);
  assert.match(image, /1 \/ 2 goals done · 1\/2 tasks done/);
  assert.match(image, />50%<\/text>/);
  assert.match(image, /Showing 3 of 4 goals/);
  assert.doesNotMatch(image, /Verify|<files>/);
  assert.throws(() => markdown(grouped.replace('later', 'unplanned')));
  assert.throws(() => markdown(grouped.replace('- group: Delivery', '- group: A\n- group: B')));
});

test('timeline uses explicit status and stage, with checkbox counters optional', async () => {
  const line = await view('view=timeline&tasks=0');
  assert.match(line, />Done<.*>Verify<.*>Now<.*>Publish<.*>Next<.*>Announce<.*>Later<.*>Read &lt;files&gt;</s);
  assert.doesNotMatch(line, /tasks? done|open tasks?/);
  const list = await view('group=1');
  assert.match(list, /A &amp; B<.*>Read &lt;files&gt;<.*1\/2 tasks done.*>Verify<.*>Delivery</s);
});

test('the first ten matching goals are selected before grouping and the embed round-trips', async () => {
  const source = Array.from({ length: 13 }, (_, i) =>
    '## G-' + i + ': Item ' + i + '\n- group: Area ' + (i % 2) + '\n- status: ' + (i === 0 ? 'done' : 'open')).join('\n');
  const query = 'group=1&top=10&hideDone=1';
  const image = await view(query, source);
  assert.match(image, /Showing 10 of 13 goals/);
  assert.match(image, />Item 10</);
  assert.doesNotMatch(image, />Item (0|11|12)</);
  const html = await view(query, source, '');
  assert.match(html, /name="top" checked/);
  assert.match(html, /\.svg\?group=1&amp;top=10&amp;hideDone=1/);
  assert.match(html, /rattle-cloudflare\?group=1&amp;top=10&amp;hideDone=1\)/);
});

test('a native area reports remaining work without inferring past completion', async () => {
  const data = {
    repo: projects[0].repo, format: 'rattle', sha, indexedAt: now().toISOString(),
    goals: [rattle('windows', 'unproved = ["older"],'), rattle('mac', 'unproved = ["installer"],')],
  };
  const env = { SNAPSHOTS: { get: () => ({ data, image: svg(data) }) } };
  const url = 'https://example.org/' + data.repo + '.svg?view=progress';
  const image = await (await worker.fetch(new Request(url), env)).text();
  assert.match(image, /2 open parts/);
  assert.doesNotMatch(image, /%|goals done/);
  const hidden = await (await worker.fetch(new Request(url + '&tasks=0'), env)).text();
  assert.doesNotMatch(hidden, /open parts|open tasks/);
});

test('the renamed project can read old snapshots and refresh all embeds at once', async () => {
  const current = 'disturbing/Rattled', old = 'disturbing/rattle';
  const previous = {
    version: 1, repo: old, format: 'rattle', ref: 'HEAD', sha, indexedAt: now().toISOString(),
    goals: [rattle('windows', 'unproved = ["older"],')],
  };
  let cached = { data: previous, image: svg(previous) };
  const keys = [];
  const store = {
    get(key) { keys.push(key); return cached; },
    put(key, value) { keys.push(key); cached = JSON.parse(value); },
  };
  const call = path => worker.fetch(new Request('https://example.org/' + path), { SNAPSHOTS: store });
  assert.equal((await call(old + '-other.svg')).status, 404);
  assert.equal((await call(current + '/anything')).status, 404);
  assert.deepEqual(keys, []);

  async function checkRoutes(expected) {
    for (const repo of [current, old, 'disturbing/rattled']) {
      assert.deepEqual(await (await call(repo + '.json')).json(), expected);
      assert.equal(await (await call(repo + '.svg')).text(), svg(expected));
      const image = await (await call(repo + '.svg?view=progress')).text();
      assert.ok(image.includes(current));
      const page = await (await call(repo + '?group=1')).text();
      assert.ok(page.includes('https://github.com/' + current + '/tree/' + expected.sha));
      assert.ok(page.includes('/' + current + '.svg?group=1'));
    }
  }
  await checkRoutes({ ...previous, repo: current });
  assert.equal(cached.data.repo, old);
  const route = '/repos/' + current + '/commits/HEAD';
  await assert.rejects(refresh(store, projects[0], now, mock({ [route]: 301 })), /GitHub HTTP 301/);
  assert.equal(cached.data, previous);
  const next = await refresh(store, projects[0], now, mock({
    [route]: branch,
    ['/repos/' + current + '/releases?per_page=5']: '[]',
    ['/repos/' + current + '/contents/rattle/goals?ref=' + branch]: '[{"type":"dir","name":"windows"}]',
    ['/' + current + '/' + branch + '/rattle/goals/windows/BUILD.bazel']: 'unproved = ["older", "extra"],',
  }));
  assert.equal(next.sha, branch);
  assert.equal(next.repo, current);
  assert.equal(next.goals[0].tasks.length, 2);
  await checkRoutes(next);
  assert.deepEqual([...new Set(keys)], [old]);
});

function release(tag, day, extra = {}) {
  return { tag_name: tag, name: tag + ' · New features', published_at: '2026-12-' + day + 'T23:10:00Z', ...extra };
}

test('the release feed orders published versions by date and only uses previews when needed', async () => {
  const entries = [
    release('v2', 12, { name: 'v2', body: '## Changes\n- **Ship** [docs](url)' }),
    release('v4', 14), release('v3', 13), release('v1', 11), release('v5', 15, { prerelease: true }),
  ];
  const list = await recentReleases(project, mock({ [feed]: JSON.stringify(entries) }));
  assert.deepEqual(list.map(r => r.tag), ['v4', 'v3', 'v2']);
  assert.equal(list[0].title, 'New features');
  assert.equal(list[2].title, 'Ship docs');
  const previews = [
    release('compiler-build', 17), release('toolchain-draft', 16, { draft: true }),
    release('toolchain-incomplete', 15, { published_at: null }),
    release('toolchain-abc1234', 14, { prerelease: true, name: 'Windows (abc1234), with -O3' }),
  ];
  const native = await recentReleases(projects[0], mock({
    ['/repos/' + projects[0].repo + '/releases?per_page=5']: JSON.stringify(previews),
  }));
  assert.deepEqual(native, [{ tag: 'toolchain-abc1234', title: 'Windows, with -O3',
    publishedAt: '2026-12-14T23:10:00.000Z', prerelease: true }]);
});

test('the cached image, layout controls, project links and README share the release selection', async () => {
  let cached;
  const entries = [release('v3', 13, { name: 'v3 · Faster <builds> & tools' }), release('v2', 12), release('v1', 11)];
  const store = {
    put(key, value) { cached = JSON.parse(value); },
    get() { return cached; },
  };
  await refresh(store, project, now, mock({ [head]: sha, [file]: fixture, [feed]: JSON.stringify(entries) }));
  const get = async path => (await worker.fetch(new Request('https://example.org/' + project.repo + path),
    { SNAPSHOTS: store })).text();
  const latest = await get('.svg');
  assert.equal(latest, cached.image);
  assert.match(latest, /Faster &lt;builds&gt; &amp; tools/);
  assert.match(latest, /Dec 13, 2026/);
  assert.doesNotMatch(latest, />v[12]<|Released v[12] |<builds>/);
  assert.equal(await get('.svg?releases=999'), latest);
  const off = await get('.svg?releases=0');
  assert.doesNotMatch(off, /Released|v3|Faster/);
  assert.equal(off, svg({ ...cached.data, releases: [] }));
  for (const layout of ['list', 'progress', 'timeline']) {
    const image = await get('.svg?view=' + layout + '&releases=3');
    assert.match(image, />v3<.*>v2<.*>v1</s);
    assert.match(image, /1 of 2 goals done/);
  }
  const html = await get('?view=progress&releases=3');
  assert.doesNotMatch(html, /<select/);
  assert.match(html, /name="view" value="progress" checked/);
  assert.match(html, /name="releases" value="3" checked/);
  assert.ok(html.includes('/disturbing/Rattled?view=progress&amp;releases=3'));
  assert.ok(html.includes('.svg?view=progress&amp;releases=3)](https://example.org/' + project.repo + '?view=progress&amp;releases=3)'));
  assert.equal(JSON.parse(await get('.json?releases=0')).releases.length, 3);
  cached.data.goals = cached.data.goals.filter(g => g.status === 'done');
  const compact = await get('.svg?hideDone=1');
  assert.match(compact, /1 of 1 goals done/);
  assert.match(compact, />v3</);
  assert.doesNotMatch(compact, /No goals|Showing 0/);
});

test('an unavailable release feed still publishes fresh goals without an empty release row', async () => {
  for (const response of [503, 'invalid JSON', 'x'.repeat(131073), '[]']) {
    let saved;
    await refresh({ put(key, value) { saved = JSON.parse(value); } }, project, now,
      mock({ [head]: sha, [file]: fixture, [feed]: response }));
    assert.deepEqual(saved.data.releases, []);
    assert.match(saved.image, /1 of 2 goals done/);
    assert.doesNotMatch(saved.image, /Released|Preview/);
  }
});
