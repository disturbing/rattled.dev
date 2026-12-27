import { markdown, rattle } from './goals.mjs';

async function read(response) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0, result = '';
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > 131072) throw Error('Source exceeds 128 KiB');
    result += decoder.decode(chunk, { stream: true });
  }
  return result + decoder.decode();
}

export async function snapshot(project, now, request = fetch) {
  const { repo, format, preview } = project;
  if (!/^[\w-]+\/[\w.-]+$/.test(repo) || repo.endsWith('/..') || repo.endsWith('/.')) throw Error('Invalid GitHub repository');
  const api = 'https://api.github.com/repos/' + repo;
  const raw = 'https://raw.githubusercontent.com/' + repo;
  async function get(url, accept = '*/*', optional = false) {
    const response = await request(url, {
      headers: { 'User-Agent': 'rattled-roadmap', accept },
      redirect: 'manual', signal: AbortSignal.timeout(15000),
    });
    if (optional && response.status === 404) return null;
    if (!response.ok) throw Error('GitHub HTTP ' + response.status + ' for ' + url);
    return read(response);
  }
  async function resolve(ref) {
    const value = await get(api + '/commits/' + encodeURIComponent(ref), 'application/vnd.github.sha');
    if (!/^[0-9a-f]{40}$/.test(value)) throw Error('Invalid commit');
    return value;
  }

  let ref = 'HEAD', sha = await resolve(ref), goals;
  if (format === 'markdown') {
    let body = await get(raw + '/' + sha + '/GOALS.md', '*/*', Boolean(preview));
    if (body === null) {
      ref = preview;
      sha = await resolve(ref);
      body = await get(raw + '/' + sha + '/GOALS.md');
    }
    goals = markdown(body);
  } else if (format === 'rattle') {
    const entries = JSON.parse(await get(api + '/contents/rattle/goals?ref=' + sha));
    const crates = entries.filter(e => e.type === 'dir').map(e => e.name).sort();
    if (crates.length > 30 || crates.some(name => !/^[a-zA-Z_]\w*$/.test(name))) throw Error('Unsupported goals directory');
    goals = [];
    for (const id of crates) {
      const build = await get(raw + '/' + sha + '/rattle/goals/' + id + '/BUILD.bazel');
      const goal = rattle(id, build);
      if (Object.hasOwn(project.groups ?? {}, id)) goal.group = project.groups[id];
      goals.push(goal);
    }
  } else throw Error('Unknown format');
  return { version: 1, repo, format, sha, ref, indexedAt: now().toISOString(), goals };
}
