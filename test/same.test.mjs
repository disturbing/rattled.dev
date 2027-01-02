// Runs the site's last JavaScript version, from git, next to the Rattle one: the same made-up GitHub, clock and requests.
// What they store and answer has to be the same, byte for byte. Delete this file when the site is meant to change.
//
//   SEED=7 ROUNDS=1000 node --test test/same.test.mjs   for other inputs, or more of them
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { github, markdown, markdownKey, native, nativeKey, newModules, oldModules, paths, branch, sha, start } from './site.mjs';

const [old, site] = await Promise.all([start(oldModules()), start(newModules())]);
after(() => Promise.all([old.stop(), site.stop()]));
const both = call => Promise.all([call(old), call(site)]);

const seed = Number(process.env.SEED ?? 1), rounds = Number(process.env.ROUNDS ?? 300);
let compared = 0, halves = 0;
after(() => console.log(`SEED=${seed}: ${compared} answers compared. ${halves} differ, only by half a character.`));

// The one difference: where the old site has half of a surrogate pair, the new one has U+FFFD. The old one stored it as an escape
// and answered with three bytes that aren't UTF-8. Neither can come from a whole character.
const whole = json => json?.replace(/(?<!\\)((?:\\\\)*)\\ud[0-9a-f]{3}/g, '$1\ufffd') ?? null;
const wholeBytes = body => Buffer.from(body.toString('latin1').replace(/\xed[\xa0-\xbf][\x80-\xbf]/g, '\xef\xbf\xbd'), 'latin1');

async function sameAnswer(target, options) {
  const [before, now] = await both(it => it.ask(target, options));
  const what = JSON.stringify([target, options]);
  if (!now.body.equals(before.body)) {
    halves++;
    const [expected, length] = [whole(wholeBytes(before.body).toString()), /content-length: \d+/i];
    assert.equal(now.body.toString(), expected, what);
    assert.equal(now.head.replace(length, ''), before.head.replace(length, ''), what);
  } else assert.equal(now.head, before.head, what);
  compared++;
}

// Refreshes both, and gives whether all went well.
async function sameRefresh(answers, options) {
  await both(it => it.clear());
  const requests = [github(answers), github(answers)];
  const [before, now] = await Promise.all([old.refresh(requests[0], options), site.refresh(requests[1], options)]);
  assert.equal(now, before);
  // A 404 on the new index is the only additional request for a legacy revision.
  const extra = requests[1].asked.filter(it => it.includes('/roadmap.json '));
  assert.ok(extra.length <= 1);
  assert.deepEqual(requests[1].asked.filter(it => !extra.includes(it)), requests[0].asked);
  for (const key of [markdownKey, nativeKey]) {
    const [before, now] = await both(it => it.get(key));
    assert.equal(now, whole(before));
  }
  return now;
}

// A small random generator, so that a failure can be repeated.
let state = seed;
function random(below) {
  state = (state + 0x6d2b79f5) | 0;
  let n = Math.imul(state ^ (state >>> 15), 1 | state);
  n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
  return ((n ^ (n >>> 14)) >>> 0) % below;
}
const pick = list => list[random(list.length)];
const some = (most, make) => Array.from({ length: random(most + 1) }, make);
const often = percent => random(10000) < percent * 100;

const pieces = [
  'Ship', 'the', 'compiler', 'a longer word', ' ', '  ', 'x', '0', '<script>alert(1)</script>', '</text>', '</desc>', '"', "'", '&', '&amp;', '&#39;', ']]>',
  '<!--', '-->', '" onload="x', '${x}', '{0}', '{}', '%', '%41', '\\', '\\"', '\\u0041', '\\ud83d', '\\n', '`', '``', '`code`', '*', '**bold**', '_', '#', '# ', '|', '$1', '$&',
  '[a](b)', '[a]', '[', ']', '(', ')', '[[a](b)](c)', '[a](b(c))', '[](x)', '[a]()', '[a](', '![i](u)', '[x] ', '- [ ] ', 'é', 'e\u0301', 'ß', 'ﬁ', '日本語', 'עברית', '‮', '…', '·', '—', '–',
  '🚀', '👩‍👩‍👧', '🇨🇦', '\u{10ffff}', '\u{10f8d3}', '\ufffd', '\ufffe', '\uffff', '\ufeff', '\u200b', '\u00a0', '\u0085', '\u2003', '\u2028', '\u2029', '\u3000', '\u1680', '\u180e',
  '\0', '\u0001', '\b', '\t', '\v', '\f', '\r', '\u001f', '\u007f', '\u009f', ',"image":"', '"repo":"', '{"data":', 'unproved = ["x"],', 'a'.repeat(60), '🚀'.repeat(30),
];
const words = (most = 6) => some(most, () => pick(pieces)).join(often(50) ? ' ' : '');
function title() {
  const text = (often(99) ? pick(['Ship ', 'É', '🚀 ', '<b>', '[l](u) ', '`c` ', '"']) : '') + words();
  return often(99.5) ? text.replace(/[\r\u2028\u2029]/g, '') : text;
}
const mark = () => (often(90) ? pick([' ', 'x', 'X']) : pick(['', '  ', 'y', '✓']));

function goalsFile() {
  const lines = often(50) ? ['# Goals', '', words()] : [];
  const areas = ['Tools', 'A & B', '<i>', 'General', 'é'.repeat(48), '🚀'.repeat(24), words(3)];
  const trimmed = text => text.replace(/[\r\u2028\u2029]/g, '').trim() || 'x';
  const size = often(3) ? 95 + random(8) : random(18);
  for (let id = 0; id < size; id++) {
    lines.push('## G-' + (often(99.5) ? String(id).padStart(3, '0') : random(3)) + ':' + pick([' ', '  ', '\t', ' \u00a0']) + title());
    const fields = ['- status: ' + (often(99.5) ? pick(['open', 'open', 'active', 'paused', 'done', 'done ', '\topen\u00a0']) : pick(['', 'Done', 'open x']))];
    if (often(50)) fields.push('- group: ' + (often(99.5) ? trimmed(pick(areas)) : pick(['', 'a'.repeat(49), '🚀'.repeat(25)])));
    if (often(30)) fields.push('- stage: ' + (often(99.5) ? pick(['next', 'later']) : 'soon'));
    if (often(20)) fields.push(pick(['- why: ' + words(), '  - status: open', '-status: x', '* [ ] no', '- status', words()]));
    if (often(0.5)) fields.push(pick(fields));
    fields.push(...some(4, () => '- [' + mark() + ']' + (often(95) ? ' ' : '') + words(8)));
    if (often(8)) {
      const fence = pick(['```', '~~~', '````', '   ```']);
      fields.push(fence + pick(['', 'md', ' `x`']), '## G-000: In a fence', '- status: nonsense', pick([fence, fence.trim() + '~', '  ' + fence.trim(), '\t' + fence.trim() + ' x', '``']));
    }
    if (often(30)) fields.sort(() => random(3) - 1);
    lines.push(...fields);
  }
  const text = lines.join(often(80) ? '\n' : '\r\n') + pick(['', '\n', '\r\n', '\r']);
  return Buffer.from(often(3) ? '\ufeff' + text : text);
}

function buildFile() {
  const quote = pick(['"', "'"]);
  const parts = some(4, () => quote + pick(['latency', 'traits', 'a_1', '_x', 'Windows']) + random(20) + quote);
  if (often(1)) parts.push(pick(['OTHER', '"a b"', '"é"', '"1a"', '""', "\"a'", 'f("x")', '"a', '"' + words(2) + '"', '']));
  const space = () => pick(['', ' ', '\n  ', ' # note, "x"]\n', '\t']);
  const list = parts.map(part => space() + part + space()).join(',') + (often(30) ? ',' : '') + space();
  const line = pick(['', '    ', '\n\n  ', '\t', often(2) ? 'x' : '']) + 'unproved' + pick([' = ', '=', '  =  ', '\n=\n']) + '[' + list + ']' + space();
  return ['load("x", "y")', 'rattle_library(', '    name = "goal",', often(20) ? '# ' + line.replaceAll('\n', '') : '', line + (often(99.5) ? pick([',', ')', ',\n)']) : pick(['', ' + X,', ';'])),
    often(0.5) ? 'unproved = [],' : 'unproved_other = ["z"],', ')'].join(often(90) ? '\n' : pick(['\r\n', '\r', '\u2028']));
}

function feed(prefix) {
  if (often(4)) return pick([500, 404, 302, '', '{}', 'null', '[', '[1,null,"x",[],{}]', '[] x', ' [ ] ']);
  const revision = () => pick(['abc1234', '0123456789abcdef', 'a'.repeat(40), 'a'.repeat(41), 'abc123', 'ABC1234']);
  return JSON.stringify(some(6, () => {
    const tag = (often(80) ? prefix : '') + pick(['v1.', 'v2.', '1.0.', 'é', '<b>', '🚀', ' ', '']) + random(30) + pick(['', '', '-' + revision(), '-beta', 'x'.repeat(20)]);
    const day = '2026-' + String(1 + random(12)).padStart(2, '0') + '-' + String(1 + random(28)).padStart(2, '0');
    return {
      tag_name: often(98) ? tag : pick([null, 5, '', '  ']),
      name: pick([undefined, null, '', tag, tag + pick([' ', ' · ', ': ', ' — ', '-', ' –- ', '']) + title(), title() + ' (' + revision() + ')', words(3), ' \u00a0' + tag + ' ', 'x'.repeat(250), '🚀'.repeat(250)]),
      body: pick([undefined, null, '', '## Notes\n\n' + words(9), '\r\n # H\r\n' + pick(['- ', '* ', '-  ', '']) + title(), '#x\n'.repeat(random(200)) + words(9), words(40) + '\n' + words(40)]),
      published_at: often(97) ? day + 'T' + pick(['00:00:00', '23:59:59', '12:34:56', '07:08:09.5', '07:08:09.123']) + 'Z' : pick([null, '', 'soon', 5, day.slice(0, 5) + '13-01T00:00:00Z']),
      ...(often(90) ? { draft: often(8), prerelease: often(40) } : { draft: pick([null, 0, '']), prerelease: pick([null, 1, 0, 'yes', '']) }),
    };
  }));
}

const choices = {
  view: ['list', 'progress', 'timeline'], releases: ['0', '1', '3'], group: ['1', ''], top: ['10', ''], hideDone: ['1', ''], tasks: ['0', '1'],
};
const every = Object.entries(choices).reduce((all, [name, values]) =>
  all.flatMap(query => values.map(value => [...query, name + '=' + value])), [[]]).map(query => query.join('&'));

function query() {
  const names = [...Object.keys(choices), 'hidedone', '%76iew', 'to%70', '', 'x', '%zz', '%'];
  const values = [...Object.values(choices).flat(), '%31', '1%30', '+1', '1+', 'pro%67ress', 'progress%00', '%', '%3', '%ff', 'é', '=1', '01', 'Progress', '"><script>'];
  return some(7, () => pick(names) + (often(95) ? '=' : '') + pick(values)).join(often(95) ? '&' : ';');
}

const routes = [native, 'disturbing/rattle', 'disturbing/rattled', markdown].flatMap(repo => ['', '.svg', '.json'].map(kind => '/' + repo + kind));

test('every combination of options, on every page and image', async () => {
  const goals = Array.from({ length: 16 }, (_, i) => [
    '## G-' + i + ': Goal ' + i + ' <b> & 🚀 with a title that goes on for longer than an image has room for', '- status: ' + ['open', 'done', 'active', 'open', 'paused'][i % 5],
    ...(i % 4 ? ['- group: ' + ['Tools', 'A & B', 'An area with a name longer than its row shows'][i % 4 - 1]] : []),
    ...(i % 3 ? ['- stage: ' + ['next', 'later'][i % 3 - 1]] : []), ...Array.from({ length: i % 4 }, (_, n) => '- [' + (n % 2 ? 'x' : ' ') + '] Task [' + n + '](u) `c`'),
  ].join('\n')).join('\n');
  const releases = JSON.stringify([1, 2, 3, 4].map(n => ({ tag_name: 'toolchain-' + n, name: 'toolchain-' + n + ' · What is <new> in ' + n, published_at: '2026-0' + n + '-0' + n + 'T10:00:00Z' })));
  const ids = ['arm64_branches', 'windows', 'edit_cycle', 'native_release', 'utf8_contracts', 'utf8', '_x', 'other_goal', ...'abcdef'];
  assert.equal(await sameRefresh({
    [paths.goals()]: goals, [paths.feed]: releases, [paths.nativeFeed]: releases,
    [paths.nativeGoals()]: JSON.stringify(ids.map(name => ({ type: 'dir', name }))),
    ...Object.fromEntries(ids.map((id, i) => [paths.build(id), 'unproved = [' + Array.from({ length: i % 4 }, (_, n) => '"part_' + n + '"') + '],'])),
  }), true);
  for (const route of routes) await sameAnswer(route);
  for (const repo of [native, markdown]) {
    for (const query of every) {
      await sameAnswer('/' + repo + '?' + query);
      await sameAnswer('/' + repo + '.svg?' + query);
    }
  }
});

test('random projects, releases and requests', async () => {
  const well = [0, 0];
  for (let round = 0; round < rounds; round++) {
    const ids = often(3) ? ['a', 'b/c', ...some(31, () => 'x')] : [...new Set(some(14, () => pick(['arm64_', 'utf8_', 'windows', '_', 'A', 'edit_cycle', 'arm64', 'utf8']) + pick(['', 'x', 'a_b', '9'])))];
    const listing = ids.map(name => ({ type: often(97) ? 'dir' : 'file', name }));
    const isPreview = often(10);
    await sameRefresh({
      [paths.goals()]: isPreview ? 404 : goalsFile(), [paths.preview]: branch, [paths.goals(branch)]: goalsFile(), [paths.feed]: feed(''),
      [paths.nativeGoals()]: JSON.stringify(listing), [paths.nativeFeed]: feed('toolchain-'), ...Object.fromEntries(ids.map(id => [paths.build(id), buildFile()])),
    }, { time: Date.UTC(1970 + random(200), random(12), random(31), random(24), random(60), random(60), random(1000)) });
    for (const [index, key] of [markdownKey, nativeKey].entries()) if (await site.get(key)) well[index]++;
    for (const repo of [native, markdown]) {
      for (const kind of ['', '.svg', '.json']) await sameAnswer('/' + repo + kind);
      for (let n = 0; n < 3; n++) await sameAnswer('/' + repo + pick(['', '.svg']) + '?' + (often(70) ? pick(every) : query()));
    }
  }
  console.log(`Of ${rounds} refreshes, ${well[0]} gave a snapshot of GOALS.md and ${well[1]} of goal crates.`);
  assert.ok(Math.min(...well) > rounds / 3, 'too few refreshes went well for this to say much');
});

test('answers of GitHub that are errors, too long, or not UTF-8', async () => {
  const goal = '## G-1: Ship\n- status: open\n', size = 131072;
  const sizes = [size - 1, size, size + 1].map(size => goal + 'x'.repeat(size - goal.length));
  const bytes = (...parts) => () => new Response(new ReadableStream({
    async start(controller) {
      for (const part of parts) {
        controller.enqueue(Buffer.from(part));
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      controller.close();
    },
  }));
  const bodies = [
    ...sizes, goal + '- [ ] ' + 'é'.repeat((size - goal.length - 6) / 2), bytes(goal, '- [ ] ', [0xf0, 0x9f], [0x9a, 0x80, 0x0a]), bytes(goal, [0xc3]), bytes(goal, [0xff]), bytes([0xef], [0xbb, 0xbf], goal),
    bytes('\ufeff\ufeff', goal), bytes([0xed, 0xa0, 0x80], goal), '', 204, 206, 301, 302, 304, 307, 400, 403, 404, 429, 500, 503,
  ];
  for (const body of bodies) {
    await sameRefresh({ [paths.goals()]: body, [paths.feed]: body, [paths.nativeHead]: body });
    await sameRefresh({ [paths.goals()]: 404, [paths.preview]: branch, [paths.goals(branch)]: body, [paths.nativeGoals()]: body, [paths.nativeFeed]: body });
  }
  for (const commit of ['', 'A'.repeat(40), 'a'.repeat(39), 'a'.repeat(41), sha + '\n', '{}']) {
    assert.equal(await sameRefresh({ [paths.head]: commit }), false);
    await sameRefresh({ [paths.goals()]: 404, [paths.preview]: commit });
  }
  for (const listing of ['{}', 'null', '[null]', '[{"type":"dir","name":"a-b"}]', '[{"type":"dir","name":"é"}]', 'x', '[{"type":"file","name":"../x"}]']) {
    await sameRefresh({ [paths.nativeGoals()]: listing });
  }
});

test('a release title that is cut in the middle of a character', async () => {
  for (const extra of [0, 1, 2]) {
    const body = '#'.repeat(400) + '\n' + 'x'.repeat(108 + extra) + ' 🚀🚀 end';
    assert.equal(await sameRefresh({ [paths.feed]: JSON.stringify([{ tag_name: 'v1', body, published_at: '2026-12-19T00:00:00Z' }]) }), true);
    for (const kind of ['', '.svg', '.json', '.svg?view=progress']) await sameAnswer('/' + markdown + kind);
  }
});

test('the length of every bar', async () => {
  const shares = Array.from({ length: 100 }, (_, n) => Array.from({ length: n + 2 }, (_, done) => [done, n + 1])).flat();
  while (shares.length) {
    const goals = shares.splice(0, 12).flatMap(([done, all], area) => Array.from({ length: all }, (_, n) =>
      ({ id: 'G-' + n, title: 'Goal', tasks: [], status: n < done ? 'done' : 'open', group: 'Area ' + area })));
    // One goal of each area comes first, as an image shows 12.
    const first = goals.filter((goal, at) => goals.findIndex(other => other.group === goal.group) === at);
    const data = { version: 1, repo: markdown, format: 'markdown', sha, ref: 'HEAD', indexedAt: '2026-12-19T01:23:45.000Z', goals: [...first, ...goals.filter(goal => !first.includes(goal))] };
    await both(it => it.put(markdownKey, JSON.stringify({ data, image: '' })));
    await sameAnswer('/' + markdown + '.svg?view=progress');
    await sameAnswer('/' + markdown + '.svg?group=1');
  }
});

test('snapshots of earlier versions, without releases or under the old name', async () => {
  await sameRefresh({ [paths.nativeGoals()]: '[{"type":"dir","name":"windows"}]', [paths.build('windows')]: 'unproved = ["a"],' });
  const value = JSON.parse(await site.get(nativeKey));
  delete value.data.releases;
  value.data.repo = 'disturbing/rattle';
  await both(it => it.put(nativeKey, JSON.stringify(value)));
  for (const route of routes) for (const query of ['', '?', '?view=timeline', '?releases=3&group=1']) await sameAnswer(route + query);
  await both(it => it.clear());
  for (const route of routes) await sameAnswer(route);
});

test('other paths, methods, hosts and headers', async () => {
  await sameRefresh({});
  const targets = [
    '/', '/?view=progress', '/copy.js', '/copy.js?v=2', '/style.css', '/style.css?v=2', '/style.css/', '/Style.css', '/favicon.ico', '/robots.txt', '//', '/./', '/../', '/.svg', '/.json', '/.',
    '/disturbing', '/disturbing/', '/x/../' + markdown, '/x/%2e%2E/' + markdown, '/%2e/' + markdown, '/disturbing\\Rattled', '/disturbing/Rattled/', '/disturbing/Rattled/..', '/disturbing/Rattled/.',
    '/disturbing/Rattled.svg/', '/disturbing/Rattled.svg.svg', '/disturbing/Rattled.json.svg', '/disturbing/Rattled.SVG', '/disturbing/RATTLED', '/disturbing/R%61ttled', '/disturbing/Rattled%2esvg', '//disturbing/Rattled',
    '/disturbing/Rattled.svg?', '/disturbing/Rattled.svg??view=progress', '/disturbing/Rattled?view=list#top', '/disturbing/Rattled#?view=progress', '/é', '/a//../' + markdown, '/disturbing/x/../Rattled.svg',
    'http://other.example/' + markdown,
  ];
  for (const target of targets) for (const method of ['GET', 'HEAD']) await sameAnswer(target, { method });
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    for (const target of ['/', '/copy.js', '/nothing', '/' + markdown + '.json']) {
      await sameAnswer(target, { method });
      await sameAnswer(target, { method, headers: 'Content-Length: 5\r\n', body: 'hello' });
    }
  }
  for (const host of ['ROADMAP.Rattled.Dev', 'a:80', 'a:443', 'a:8787', 'a:0080', 'a:', '127.0.0.1:8787', '[::1]:99', '[::1]']) await sameAnswer('/' + markdown, { host });
  for (const headers of ['If-None-Match: "x"\r\n', 'Range: bytes=0-9\r\n', 'Accept-Encoding: gzip, br\r\n', 'Origin: https://a.example\r\n']) await sameAnswer('/' + markdown + '.json', { headers });
  for (let n = 0; n < 300; n++) await sameAnswer(pick(routes) + '?' + query());
});
