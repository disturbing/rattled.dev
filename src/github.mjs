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

async function get(request, url, accept = '*/*', optional = false) {
  const response = await request(url, {
    headers: { 'User-Agent': 'rattled-roadmap', accept },
    redirect: 'manual', signal: AbortSignal.timeout(15000),
  });
  if (optional && response.status === 404) return null;
  if (!response.ok) throw Error('GitHub HTTP ' + response.status + ' for ' + url);
  return read(response);
}

export async function recentReleases({ repo, releasePrefix = '' }, request = fetch) {
  const url = 'https://api.github.com/repos/' + repo + '/releases?per_page=5';
  const entries = JSON.parse(await get(request, url, 'application/vnd.github+json'));
  const published = entries.filter(r => r && !r.draft && typeof r.tag_name === 'string' &&
    r.tag_name.trim() && r.tag_name.startsWith(releasePrefix) &&
    typeof r.published_at === 'string' && Number.isFinite(Date.parse(r.published_at)));
  const stable = published.filter(r => !r.prerelease);
  return (stable.length ? stable : published)
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
    .slice(0, 3)
    .map(r => {
      const tag = r.tag_name;
      let title = typeof r.name === 'string' ? r.name.trim() : '';
      if (title === tag || (title.startsWith(tag) && /^[ ·:–—-]/.test(title.slice(tag.length)))) {
        title = title.slice(tag.length).replace(/^[ ·:–—-]+/, '');
      }
      const revision = /-([0-9a-f]{7,40})$/.exec(tag)?.[1];
      if (revision) title = title.replace(' (' + revision + ')', '');
      if (!title && typeof r.body === 'string') {
        const line = r.body.slice(0, 512).split(/\r?\n/).find(s => s.trim() && !s.trim().startsWith('#')) || '';
        title = line.replace(/^[-*] /, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`]/g, '');
      }
      return {
        tag, title: Array.from(title.replace(/\s+/g, ' ').trim()).slice(0, 200).join(''),
        publishedAt: new Date(r.published_at).toISOString(), prerelease: Boolean(r.prerelease),
      };
    });
}

export async function snapshot(project, now, request = fetch) {
  const { repo, format, preview } = project;
  if (!/^[\w-]+\/[\w.-]+$/.test(repo) || repo.endsWith('/..') || repo.endsWith('/.')) throw Error('Invalid GitHub repository');
  const api = 'https://api.github.com/repos/' + repo;
  const raw = 'https://raw.githubusercontent.com/' + repo;
  async function resolve(ref) {
    const value = await get(request, api + '/commits/' + encodeURIComponent(ref), 'application/vnd.github.sha');
    if (!/^[0-9a-f]{40}$/.test(value)) throw Error('Invalid commit');
    return value;
  }

  let ref = 'HEAD', sha = await resolve(ref), goals;
  if (format === 'markdown') {
    let body = await get(request, raw + '/' + sha + '/GOALS.md', '*/*', Boolean(preview));
    if (body === null) {
      ref = preview;
      sha = await resolve(ref);
      body = await get(request, raw + '/' + sha + '/GOALS.md');
    }
    goals = markdown(body);
  } else if (format === 'rattle') {
    const entries = JSON.parse(await get(request, api + '/contents/rattle/goals?ref=' + sha));
    const crates = entries.filter(e => e.type === 'dir').map(e => e.name).sort();
    if (crates.length > 30 || crates.some(name => !/^[a-zA-Z_]\w*$/.test(name))) throw Error('Unsupported goals directory');
    goals = [];
    for (const id of crates) {
      const build = await get(request, raw + '/' + sha + '/rattle/goals/' + id + '/BUILD.bazel');
      const goal = rattle(id, build);
      if (Object.hasOwn(project.groups ?? {}, id)) goal.group = project.groups[id];
      goals.push(goal);
    }
  } else throw Error('Unknown format');
  return { version: 1, repo, format, sha, ref, indexedAt: now().toISOString(), goals };
}
