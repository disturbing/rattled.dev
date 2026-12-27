import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdown, rattle } from '../src/goals.mjs';
import { snapshot } from '../src/github.mjs';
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
    '/repos/disturbing/rattle/commits/HEAD': sha,
    ['/repos/disturbing/rattle/contents/rattle/goals?ref=' + sha]: JSON.stringify([
      { type: 'dir', name: 'windows' }, { type: 'file', name: 'README.md' }, { type: 'dir', name: 'edit_cycle' },
    ]),
    ['/disturbing/rattle/' + sha + '/rattle/goals/edit_cycle/BUILD.bazel']: 'unproved = ["latency", "traits"],',
    ['/disturbing/rattle/' + sha + '/rattle/goals/windows/BUILD.bazel']: 'unproved = ["older"],',
  }));
  assert.deepEqual(result.goals.map(g => g.title), ['Edit cycle', 'Windows']);
  assert.equal(summary(result), '2 goals  ·  3 open tasks');
  assert.equal(result.indexedAt, now().toISOString());
  assert.match(svg(result), /2026-12-19 01:23 UTC/);
});

const head = '/repos/disturbing/rattle-cloudflare/commits/HEAD';
const file = '/disturbing/rattle-cloudflare/' + sha + '/GOALS.md';
const project = projects[1];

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
  const run = source => refresh(store, project, now, mock({ [head]: sha, [file]: source }));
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
