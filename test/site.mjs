// Runs the site in local workerd, with an in-memory KV namespace and a made-up GitHub and clock.
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const root = fileURLToPath(new URL('..', import.meta.url));

// The last commit whose Worker was JavaScript, which the comparison runs.
const javascript = 'c7a10c8d3dd542f93b352001455e3922c9ffd992';

function git(...words) {
  return execFileSync('git', ['-C', root, ...words], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

export function oldModules() {
  try {
    git('cat-file', '-e', javascript + '^{commit}');
  } catch {
    git('fetch', '--depth=1', 'origin', javascript); // A shallow clone.
  }
  return ['worker', 'github', 'goals', 'page', 'projects', 'render']
    .map(name => [name + '.mjs', git('show', javascript + ':src/' + name + '.mjs')]);
}

export const newModules = () => [
  // Next to the build here, and a folder apart in the repository.
  ['worker.mjs', readFileSync(root + 'src/entry.mjs', 'utf8').replace('../build/', './')],
  ...['shim.mjs', 'host.mjs', 'app.wasm'].map(name => [name, readFileSync(root + 'build/' + name)]),
];

// Time stands still, at what the last refresh was told. A refresh for the cron `impatient` waits 1 second and not 15.
const clock = `
import worker from './worker.mjs';
const Real = Date, timeout = AbortSignal.timeout;
let now = 0, isImpatient = false;
AbortSignal.timeout = ms => timeout.call(AbortSignal, isImpatient ? ms / 15 : ms);
globalThis.Date = class extends Real {
  constructor(...time) { super(...(time.length ? time : [now])); }
  static now() { return now; }
};
export default {
  fetch: worker.fetch,
  scheduled(event, ...rest) {
    now = event.scheduledTime;
    isImpatient = event.cron === 'impatient';
    return worker.scheduled(event, ...rest);
  },
};`;

export const now = new Date('2026-12-19T01:23:45Z');
export const sha = 'a'.repeat(40), branch = 'b'.repeat(40);
export const native = 'disturbing/Rattled', markdown = 'disturbing/rattle-cloudflare';
// Where the snapshots of the two are.
export const nativeKey = 'disturbing/rattle', markdownKey = markdown;

export const paths = {
  head: '/repos/' + markdown + '/commits/HEAD',
  preview: '/repos/' + markdown + '/commits/contributor-roadmap',
  goals: (at = sha) => '/' + markdown + '/' + at + '/GOALS.md',
  feed: '/repos/' + markdown + '/releases?per_page=5',
  nativeHead: '/repos/' + native + '/commits/HEAD',
  index: (at = sha) => '/' + native + '/' + at + '/roadmap.json',
  nativeGoals: (at = sha) => '/repos/' + native + '/contents/rattle/goals?ref=' + at,
  build: (id, at = sha) => '/' + native + '/' + at + '/rattle/goals/' + id + '/BUILD.bazel',
  nativeFeed: '/repos/' + native + '/releases?per_page=5',
};

// A GitHub with these answers by path: a body, a status or a Response. Both projects are well unless the answers say otherwise.
// It keeps what it was asked for in `asked`.
export function github(answers = {}) {
  const all = {
    [paths.head]: sha, [paths.goals()]: '## G-001: Ship\n- status: open', [paths.feed]: '[]',
    [paths.nativeHead]: sha, [paths.index()]: 404, [paths.index(branch)]: 404, [paths.nativeGoals()]: '[]', [paths.nativeFeed]: '[]', ...answers,
  };
  const asked = [];
  const answer = request => {
    const { host, pathname, search } = new URL(request.url), path = pathname + search;
    asked.push([request.method, request.url, request.headers.get('user-agent'), request.headers.get('accept')].join(' '));
    const isRaw = host === 'raw.githubusercontent.com';
    if (!Object.hasOwn(all, path) || (isRaw ? path.startsWith('/repos/') : host !== 'api.github.com')) return new Response('unexpected', { status: 418 });
    const value = all[path];
    if (typeof value === 'function') return value();
    return typeof value === 'number' ? new Response(null, { status: value }) : new Response(value);
  };
  return Object.assign(answer, { asked });
}

// Thousands of connections can use up a busy computer's ports for a moment. No request has been sent by then, so try again.
async function connected(port, tries = 10) {
  const socket = connect(port, '127.0.0.1');
  try {
    await once(socket, 'connect');
    return socket;
  } catch (error) {
    if (tries === 0) throw error;
    await new Promise(resolve => setTimeout(resolve, 1000));
    return connected(port, tries - 1);
  }
}

export async function start(modules) {
  const site = { github: github() };
  const server = new Miniflare(convertV4MiniflareOptions({
    modulesRoot: '/site',
    modules: [['clock.mjs', clock], ...modules].map(([name, contents]) =>
      ({ type: name.endsWith('.wasm') ? 'CompiledWasm' : 'ESModule', path: '/site/' + name, contents })),
    compatibilityDate: '2026-12-17',
    kvNamespaces: ['SNAPSHOTS'],
    unsafeDirectSockets: [{ host: '127.0.0.1', port: 0 }],
    outboundService: request => site.github(request),
    // What the Worker logs on purpose. Set SITE_LOG=1 to see it.
    handleStructuredLogs: process.env.SITE_LOG ? line => console.error(line.message) : () => {},
  }));
  await server.ready;
  const kv = await server.getKVNamespace('SNAPSHOTS');
  const { port } = await server.unsafeGetDirectURL();
  return {
    get: key => kv.get(key),
    put: (key, value) => kv.put(key, value),
    clear: async () => { for (const { name } of (await kv.list()).keys) await kv.delete(name); },
    // Gives whether every project was refreshed.
    async refresh(github, { time = now, cron = '17 */6 * * *' } = {}) {
      site.github = github;
      const worker = await server.getWorker();
      return (await worker.scheduled({ cron, scheduledTime: new Date(time) })).outcome === 'ok';
    },
    // The very bytes of an answer. `target` goes on the request line as it is, which `fetch` would tidy up.
    async ask(target, { method = 'GET', host = 'roadmap.rattled.dev', headers = '', body = '' } = {}) {
      const socket = await connected(port), chunks = [];
      socket.write(`${method} ${target} HTTP/1.1\r\nHost: ${host}\r\n${headers}Connection: close\r\n\r\n${body}`);
      for await (const chunk of socket) chunks.push(chunk);
      const all = Buffer.concat(chunks), end = all.indexOf('\r\n\r\n');
      return { head: all.subarray(0, end).toString('latin1'), body: all.subarray(end + 4) };
    },
    stop: () => server.dispose(),
  };
}
