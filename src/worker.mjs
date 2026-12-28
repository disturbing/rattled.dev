import { snapshot, recentReleases } from './github.mjs';
import { projects } from './projects.mjs';
import { svg, options } from './render.mjs';
import { page, copy, css } from './page.mjs';

export async function refresh(storage, project, now, request) {
  const data = await snapshot(project, now, request);
  try {
    data.releases = await recentReleases(project, request);
  } catch (error) {
    // Release metadata is optional. Never delay a good goals update on a failed feed.
    console.warn({ repo: project.repo, releases: error.message });
    data.releases = [];
  }
  const image = svg(data);
  await storage.put(project.storageKey ?? project.repo, JSON.stringify({ data, image }));
  return data;
}

async function scheduled(event, env) {
  const failures = [];
  for (const project of projects) {
    try {
      const data = await refresh(env.SNAPSHOTS, project, () => new Date());
      console.log({ repo: data.repo, sha: data.sha, goals: data.goals.length });
    } catch (error) {
      console.error({ repo: project.repo, error: error.message });
      failures.push(project.repo);
    }
  }
  if (failures.length) throw Error('Index failed for ' + failures.join(', '));
}

async function serve(request, env) {
  const { pathname, origin, searchParams } = new URL(request.url);
  const response = (text, mime = 'text/plain', status = 200) => new Response(request.method === 'HEAD' ? null : text, {
    status,
    headers: {
      'Content-Type': mime + '; charset=utf-8',
      'Cache-Control': status === 200 ? 'public, max-age=300' : 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      ...(status === 405 ? { Allow: 'GET, HEAD' } : {}),
      ...(mime === 'application/json' ? { 'Access-Control-Allow-Origin': '*' } : {}),
    },
  });
  if (!['GET', 'HEAD'].includes(request.method)) return response('Read only', 'text/plain', 405);
  if (pathname === '/copy.js') return response(copy, 'text/javascript');
  if (pathname === '/style.css') return response(css, 'text/css');
  const path = pathname === '/' ? '/' + projects[0].repo : pathname;
  const ext = /\.(svg|json)$/.exec(path)?.[0] || '';
  const project = projects.find(p =>
    [p.repo, ...(p.aliases ?? [])].some(repo => '/' + repo + ext === path));
  if (!project) return response('Unknown roadmap', 'text/plain', 404);
  const cached = await env.SNAPSHOTS.get(project.storageKey ?? project.repo, { type: 'json', cacheTtl: 300 });
  if (!cached) return response('Awaiting first successful index', 'text/plain', 503);
  // A snapshot indexed before a rename still describes the same commit.
  const data = cached.data.repo === project.repo ? cached.data : { ...cached.data, repo: project.repo };
  const prefs = options(searchParams);
  if (ext === '.svg') {
    const custom = prefs.view !== 'list' || prefs.grouped || prefs.hideDone || prefs.top || !prefs.tasks || prefs.releases !== 1;
    return response(custom || data !== cached.data ? svg(data, prefs) : cached.image, 'image/svg+xml');
  }
  if (ext === '.json') return response(JSON.stringify(data), 'application/json');
  return response(page(data, origin, prefs), 'text/html');
}

export default { fetch: serve, scheduled };
