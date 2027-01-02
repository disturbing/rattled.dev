// What the site does, seen from outside: the Worker runs in workerd, with a made-up GitHub.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { branch, github, markdown, markdownKey, native, nativeKey, newModules, now, paths, sha, start } from './site.mjs';

const site = await start(newModules());
after(() => site.stop());
beforeEach(() => site.clear());

const fixture = [
  '# Goals', '## G-007: Parse <status> & labels', '- status: open',
  '- [ ] document', '- [x] implement',
  '~~~', '## G-002: ignore this', '- status: open', '~~~',
  '## G-001: Ship', '- status: done',
].join('\r\n');

const stored = async key => JSON.parse(await site.get(key));
async function read(path, options) {
  const { head, body } = await site.ask('/' + path, options);
  return { status: Number(head.split(' ')[1]), head, text: body.toString() };
}
const text = async path => (await read(path)).text;

// The data that a GOALS.md gives, or null if the refresh fails.
async function goals(source) {
  await site.clear();
  const isWell = await site.refresh(github({ [paths.goals()]: source }));
  const value = await stored(markdownKey);
  assert.equal(isWell, value !== null);
  return value?.data.goals ?? null;
}

// The same for the BUILD files of goal crates.
async function crates(builds) {
  await site.clear();
  const isWell = await site.refresh(github({
    [paths.nativeGoals()]: JSON.stringify(Object.keys(builds).map(name => ({ type: 'dir', name }))),
    ...Object.fromEntries(Object.entries(builds).map(([id, build]) => [paths.build(id), build])),
  }));
  const value = await stored(nativeKey);
  assert.equal(isWell, value !== null);
  return value?.data ?? null;
}

test('Markdown preserves priority, counts checkboxes and skips examples', async () => {
  const list = await goals(fixture);
  assert.deepEqual(list.map(g => [g.id, g.status]), [['G-007', 'open'], ['G-001', 'done']]);
  assert.deepEqual(list[0].tasks.map(t => t.done), [false, true]);
  assert.match(await text(markdown + '.svg'), />1 of 2 goals done  ·  1 open task</);
  for (const invalid of ['', fixture + '\n' + fixture, fixture.replace('open', 'typo'), '## G-001: Missing']) {
    assert.equal(await goals(invalid), null);
  }
});

test('native goals accept literal lists with comments and reject computed or ambiguous parts', async () => {
  const parse = async list => (await crates({ arm64_branches: 'rattle_library(\n  unproved = ' + list + ',\n)' }))?.goals[0] ?? null;
  assert.deepEqual((await parse('["a", # pending\n "b",]')).tasks.map(t => t.title), ['a', 'b']);
  assert.equal((await parse('[]')).status, 'done');
  for (const invalid of ['OTHER', '["x"] + MORE', '["x", "x"]', '["../outside"]', '[fn()]']) {
    assert.equal(await parse(invalid), null);
  }
});

test('a single revision supplies all native goals regardless of directory order', async () => {
  const request = github({
    [paths.nativeGoals()]: JSON.stringify([
      { type: 'dir', name: 'windows' }, { type: 'file', name: 'README.md' }, { type: 'dir', name: 'edit_cycle' },
    ]),
    [paths.build('edit_cycle')]: 'unproved = ["latency", "traits"],',
    [paths.build('windows')]: 'unproved = ["older"],',
  });
  assert.equal(await site.refresh(request), true);
  const { data } = await stored(nativeKey);
  assert.deepEqual(data.goals.map(g => g.title), ['Edit cycle', 'Windows']);
  assert.equal(data.indexedAt, now.toISOString());
  const image = await text(native + '.svg');
  assert.match(image, />2 goals  ·  3 open tasks</);
  assert.match(image, /2026-12-19 01:23 UTC/);
  const asked = path => 'GET https://' + path + ' rattled-roadmap ';
  assert.deepEqual(request.asked.slice(0, 6), [
    asked('api.github.com' + paths.nativeHead) + 'application/vnd.github.sha',
    asked('raw.githubusercontent.com' + paths.index()) + '*/*',
    asked('api.github.com' + paths.nativeGoals()) + '*/*',
    asked('raw.githubusercontent.com' + paths.build('edit_cycle')) + '*/*',
    asked('raw.githubusercontent.com' + paths.build('windows')) + '*/*',
    asked('api.github.com' + paths.nativeFeed) + 'application/vnd.github+json',
  ]);
});

test('preview is only used on a missing file, default branch wins once merged', async () => {
  assert.equal(await site.refresh(github({ [paths.goals()]: 404, [paths.preview]: branch, [paths.goals(branch)]: fixture })), true);
  const { data } = await stored(markdownKey);
  assert.equal(data.sha, branch);
  assert.equal(data.ref, 'contributor-roadmap');
  assert.match(await text(markdown), /Preview · contributor-roadmap/);
  assert.equal(await site.refresh(github({ [paths.goals()]: fixture })), true);
  assert.equal((await stored(markdownKey)).data.ref, 'HEAD');
});

test('a failed refresh never replaces the last good image', async () => {
  assert.equal(await site.refresh(github({ [paths.goals()]: fixture })), true);
  const previous = await site.get(markdownKey);
  assert.match(JSON.parse(previous).image, /Parse &lt;status&gt; &amp; labels/);
  // One that leads to a good answer, which must not be followed.
  const moved = () => new Response(null, { status: 302, headers: { location: 'https://raw.githubusercontent.com' + paths.goals(branch) } });
  for (const failure of [moved, 429, 500, 'not goals', 'x'.repeat(131073)]) {
    await site.clear();
    await site.put(markdownKey, previous);
    assert.equal(await site.refresh(github({ [paths.goals()]: failure, [paths.goals(branch)]: fixture })), false);
    assert.equal(await site.get(markdownKey), previous);
    // The other project is refreshed all the same.
    assert.notEqual(await site.get(nativeKey), null);
  }
});

test('a request that takes too long fails, before the answer or in the middle of it', async () => {
  const stalls = [
    () => new Promise(() => {}),
    () => new Response(new ReadableStream({ start: controller => controller.enqueue(Buffer.from(fixture)) })),
  ];
  for (const stall of stalls) {
    await site.clear();
    assert.equal(await site.refresh(github({ [paths.goals()]: stall }), { cron: 'impatient' }), false);
    assert.equal(await site.get(markdownKey), null);
    assert.notEqual(await site.get(nativeKey), null);
  }
});

test('only configured GET and HEAD paths can access stored data, with escaped SVG and HTML', async () => {
  // Without snapshots, any path that reads one answers 503.
  assert.equal((await read('unlisted/repo.svg')).status, 404);
  assert.equal((await read(markdown, { method: 'POST' })).status, 405);
  assert.equal((await read(native)).status, 503);
  await goals(fixture);
  const image = await read(markdown + '.svg');
  assert.match(image.head, /content-type: image\/svg\+xml/i);
  assert.match(image.head, /cache-control: .*max-age=300/i);
  const { data, image: cached } = await stored(markdownKey);
  assert.equal(image.text, cached);
  assert.deepEqual(JSON.parse(await text(markdown + '.json')), data);
  const html = await text(markdown);
  assert.match(html, /Parse &lt;status&gt; &amp; labels/);
  assert.doesNotMatch(html, /<status>/);
  assert.equal((await read(markdown, { method: 'HEAD' })).text, '');
});

test('a snapshot that can’t be read gives an error that no cache keeps', async () => {
  for (const value of ['', 'null', '{"data":{},"image":"x"}', '{"data":{"version":1']) {
    await site.put(markdownKey, value);
    const { status, head } = await read(markdown);
    assert.equal(status, 500);
    assert.match(head, /cache-control: no-store/i);
  }
});

const grouped = [
  '## G-001: Read <files>', '- status: open', '- group: A & B', '- stage: later', '- [x] One', '- [ ] Two',
  '## G-002: Verify', '- status: done', '- group: A & B',
  '## G-003: Publish', '- status: active', '- group: Delivery',
  '## G-004: Announce', '- status: open', '- stage: next', '- group: Delivery',
].join('\n');

async function view(query, source = grouped, ext = '.svg') {
  assert.notEqual(await goals(source), null);
  return text(markdown + ext + '?' + query);
}

test('area counters preserve full denominators and escape labels even when hiding completed rows', async () => {
  const image = await view('view=progress&hideDone=1');
  assert.match(image, /A &amp; B/);
  assert.match(image, /1 \/ 2 goals done · 1\/2 tasks done/);
  assert.match(image, />50%<\/text>/);
  assert.match(image, /Showing 3 of 4 goals/);
  assert.doesNotMatch(image, /Verify|<files>/);
  assert.equal(await goals(grouped.replace('later', 'unplanned')), null);
  assert.equal(await goals(grouped.replace('- group: Delivery', '- group: A\n- group: B')), null);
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
  await crates({ mac: 'unproved = ["installer"],', linux: 'unproved = ["older"],' });
  const image = await text(native + '.svg?view=progress');
  assert.match(image, /2 open parts/);
  assert.doesNotMatch(image, /%|goals done/);
  assert.doesNotMatch(await text(native + '.svg?view=progress&tasks=0'), /open parts|open tasks/);
});

test('the renamed project can read old snapshots and refresh all embeds at once', async () => {
  const current = native, old = 'disturbing/rattle';
  await crates({ windows: 'unproved = ["older"],' });
  const { data: { releases, ...data }, image } = await stored(nativeKey);
  const previous = { ...data, repo: old };
  await site.put(nativeKey, JSON.stringify({ data: previous, image: image.replaceAll(current, old) }));
  assert.equal((await read(old + '-other.svg')).status, 404);
  assert.equal((await read(current + '/anything')).status, 404);

  async function checkRoutes(expected) {
    const drawn = await text(current + '.svg');
    assert.ok(drawn.includes(current + ' roadmap'));
    for (const repo of [current, old, 'disturbing/rattled']) {
      assert.deepEqual(JSON.parse(await text(repo + '.json')), expected);
      assert.equal(await text(repo + '.svg'), drawn);
      assert.ok((await text(repo + '.svg?view=progress')).includes(current));
      const page = await text(repo + '?group=1');
      assert.ok(page.includes('https://github.com/' + current + '/tree/' + expected.sha));
      assert.ok(page.includes('/' + current + '.svg?group=1'));
    }
  }
  await checkRoutes({ ...previous, repo: current });
  assert.equal((await stored(nativeKey)).data.repo, old);
  assert.equal(await site.refresh(github({ [paths.nativeHead]: 301 })), false);
  assert.deepEqual((await stored(nativeKey)).data, previous);
  assert.equal(await site.refresh(github({
    [paths.nativeHead]: branch,
    [paths.nativeGoals(branch)]: '[{"type":"dir","name":"windows"}]',
    [paths.build('windows', branch)]: 'unproved = ["older", "extra"],',
  })), true);
  const next = (await stored(nativeKey)).data;
  assert.equal(next.sha, branch);
  assert.equal(next.repo, current);
  assert.equal(next.goals[0].tasks.length, 2);
  assert.equal(next.goals[0].group, 'Targets');
  await checkRoutes(next);
  assert.equal(await site.get(current), null);
});

function release(tag, day, extra = {}) {
  return { tag_name: tag, name: tag + ' · New features', published_at: '2026-12-' + day + 'T23:10:00Z', ...extra };
}

test('the release feed orders published versions by date and only uses previews when needed', async () => {
  const entries = [
    release('v2', 12, { name: 'v2', body: '## Changes\n- **Ship** [docs](url)' }),
    release('v4', 14), release('v3', 13), release('v1', 11), release('v5', 15, { prerelease: true }),
  ];
  const previews = [
    release('compiler-build', 17), release('toolchain-draft', 16, { draft: true }),
    release('toolchain-incomplete', 15, { published_at: null }),
    release('toolchain-abc1234', 14, { prerelease: true, name: 'Windows (abc1234), with -O3' }),
  ];
  assert.equal(await site.refresh(github({ [paths.feed]: JSON.stringify(entries), [paths.nativeFeed]: JSON.stringify(previews) })), true);
  const list = (await stored(markdownKey)).data.releases;
  assert.deepEqual(list.map(r => r.tag), ['v4', 'v3', 'v2']);
  assert.equal(list[0].title, 'New features');
  assert.equal(list[2].title, 'Ship docs');
  assert.deepEqual((await stored(nativeKey)).data.releases, [{ tag: 'toolchain-abc1234', title: 'Windows, with -O3',
    publishedAt: '2026-12-14T23:10:00.000Z', prerelease: true }]);
});

test('the cached image, layout controls, project links and README share the release selection', async () => {
  const entries = [release('v3', 13, { name: 'v3 · Faster <builds> & tools' }), release('v2', 12), release('v1', 11)];
  assert.equal(await site.refresh(github({ [paths.goals()]: fixture, [paths.feed]: JSON.stringify(entries) })), true);
  const cached = await stored(markdownKey);
  const get = path => text(markdown + path);
  const latest = await get('.svg');
  assert.equal(latest, cached.image);
  assert.match(latest, /Faster &lt;builds&gt; &amp; tools/);
  assert.match(latest, /Dec 13, 2026/);
  assert.doesNotMatch(latest, />v[12]<|Released v[12] |<builds>/);
  assert.equal(await get('.svg?releases=999'), latest);
  const off = await get('.svg?releases=0');
  assert.doesNotMatch(off, /Released|v3|Faster/);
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
  assert.ok(html.includes('.svg?view=progress&amp;releases=3)](http://roadmap.rattled.dev/' + markdown + '?view=progress&amp;releases=3)'));
  assert.equal(JSON.parse(await get('.json?releases=0')).releases.length, 3);
  cached.data.goals = cached.data.goals.filter(g => g.status === 'done');
  await site.put(markdownKey, JSON.stringify(cached));
  const compact = await get('.svg?hideDone=1');
  assert.match(compact, /1 of 1 goals done/);
  assert.match(compact, />v3</);
  assert.doesNotMatch(compact, /No goals|Showing 0/);
});

test('an unavailable release feed still publishes fresh goals without an empty release row', async () => {
  for (const response of [503, 'invalid JSON', 'x'.repeat(131073), '[]']) {
    await site.clear();
    assert.equal(await site.refresh(github({ [paths.goals()]: fixture, [paths.feed]: response })), true);
    const saved = await stored(markdownKey);
    assert.deepEqual(saved.data.releases, []);
    assert.match(saved.image, /1 of 2 goals done/);
    assert.doesNotMatch(saved.image, /Released|Preview/);
  }
});

test('source parts use pinned links, preserve gates and reject an invalid index without replacing the cache', async () => {
  const base = { id: 'windows.older', title: '<older>', gate: 'person', file: 'backend/goals.rt', line: 8, claim: 'claim.windows.older' };
  const small = { ...base, id: 'small.G-011', claim: 'claim.small.G-011', gate: 'paused' };
  const load = (parts, version = 1) => github({ [paths.index()]: JSON.stringify({ version, parts }) });
  const request = load([base, small, { ...base, id: 'skip.me', claim: 'claim.skip.me', gate: 'excluded' }]);
  assert.equal(await site.refresh(request), true);
  assert.equal(request.asked.some(it => it.includes(paths.nativeGoals())), false);
  const before = await stored(nativeKey);
  assert.deepEqual(before.data.goals.map(g => [g.id, g.status]), [['windows', 'open'], ['small', 'paused']]);
  const html = await text(native);
  assert.ok(html.includes('/blob/' + sha + '/backend/goals.rt#L8'));
  assert.ok(html.includes('&lt;older&gt; (human review)'));
  for (const invalid of [load([base, base]), load([base], 2), load([{ ...base, file: '../outside.rt' }]), github({ [paths.index()]: 500 })]) {
    assert.equal(await site.refresh(invalid), false);
    assert.deepEqual(await stored(nativeKey), before);
  }
});

test('each source refresh replaces the package links, even when the last part goes away', async () => {
  const file = 'rattle/tools/contract-guard/goals.rt';
  const part = (number, line) => ({
    id: 'small.G-' + number, title: 'Check the guard', priority: null, gate: 'paused',
    size: 'small', needs: [], scope: ['rattle/tools/contract-guard/**'], kind: 'test',
    evidence: 'not displayed or executed', package: 'rattle/tools/contract-guard', file,
    item: 'small_g_' + number, claim: 'claim.small.G-' + number, line,
  });
  const refresh = async (at, parts) => {
    const request = github({ [paths.nativeHead]: at, [paths.index(at)]: JSON.stringify({ version: 1, parts }) });
    assert.equal(await site.refresh(request), true);
    assert.equal(request.asked.some(it => it.includes('/contents/rattle/goals')), false);
    const snapshot = JSON.parse(await text(native + '.json'));
    assert.equal(snapshot.sha, at);
    return snapshot.goals;
  };
  const first = await refresh(sha, [part('002', 9), part('005', 20)]);
  assert.deepEqual(first[0].tasks.map(t => t.source), [file + '#L9', file + '#L20']);
  assert.equal(first[0].status, 'paused');
  assert.ok((await text(native)).includes('/blob/' + sha + '/' + file + '#L20'));

  await refresh(branch, [part('005', 9)]);
  const html = await text(native);
  assert.ok(html.includes('/blob/' + branch + '/' + file + '#L9'));
  assert.ok(!html.includes(sha));
  assert.doesNotMatch(html, /G-002|not displayed or executed/);
  for (const parts of [[], [{ ...part('005', 9), gate: 'excluded' }]]) {
    assert.deepEqual(await refresh(branch, parts), []);
    const empty = await text(native);
    assert.ok(empty.includes('/blob/' + branch + '/ROADMAP.md'));
    assert.doesNotMatch(empty, /rattle\/goals|unproved list|G-005/);
  }
});
