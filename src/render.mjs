export function escape(value) {
  return value.replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function shorten(value, max) {
  const letters = Array.from(value);
  return escape(letters.length > max ? letters.slice(0, max - 1).join('') + '…' : value);
}

const palette = { open: '#b7abff', active: '#ffb16f', done: '#6ee2ba', paused: '#bbc0d1' };
const labels = { open: 'Open', active: 'Active', done: 'Done', paused: 'Paused' };

function horizon() {
  const ridges = [
    ['#413b61', 'M350 116 430 89 458 91 535 49 567 62 628 28 667 49 716 38 800 68'],
    ['#675888', 'M390 116 482 85 522 92 615 55 662 71 748 29 800 49'],
    ['#393452', 'M380 116 502 99 560 73 596 82 645 62 687 80 742 64 800 78'],
    ['#232239', 'M440 116 536 95 577 101 689 73 730 86 800 61'],
  ];
  return `<g aria-hidden="true">
    <defs><linearGradient id="dusk" x1="0" x2="1"><stop stop-color="#151624"/><stop offset="1" stop-color="#383153"/></linearGradient>
    <linearGradient id="sun" x2="0" y2="1"><stop stop-color="#ffdb99"/><stop offset="1" stop-color="#ff8363"/></linearGradient></defs>
    <path fill="url(#dusk)" d="M310 0H784Q800 0 800 16V116H310Z"/>
    <circle cx="672" cy="54" r="48" fill="#ffa280" opacity=".08"/>
    <circle cx="672" cy="54" r="34" fill="url(#sun)"/>
    <path stroke="#ffe4bf" stroke-width="1.7" d="M532 19v8m-4-4h8m201-10v6m-3-3h6M593 13v2m-100 27v2m282-17v2m-215 9v2"/>
    ${ridges.map(([color, path]) => `<path d="${path}V116Z" fill="${color}"/>`).join('')}
    <path fill="#151624" d="M310 116 420 84 474 98 520 86 601 106 695 90 733 97 800 80V116Z"/>
  </g>`;
}

export function summary({ goals, format }, showTasks = true) {
  const done = goals.filter(g => g.status === 'done').length;
  const tasks = goals.reduce((n, g) => n + g.tasks.filter(t => !t.done).length, 0);
  const count = format === 'rattle' ? goals.length + ' goals' : done + ' of ' + goals.length + ' goals done';
  if (!showTasks) return count;
  return count + '  ·  ' + tasks + ' open ' + (tasks === 1 ? 'task' : 'tasks');
}

const stages = { done: 'Done', active: 'Now', next: 'Next', later: 'Later', open: 'Open', paused: 'Paused' };

export function options(params = new URLSearchParams()) {
  const view = params.get('view');
  const releases = params.get('releases');
  return {
    view: ['progress', 'timeline'].includes(view) ? view : 'list',
    releases: releases === '0' ? 0 : releases === '3' ? 3 : 1,
    grouped: params.get('group') === '1',
    top: params.get('top') === '10',
    hideDone: params.get('hideDone') === '1',
    tasks: params.get('tasks') !== '0',
  };
}

const area = goal => goal.group || 'General';
const stage = goal => goal.status === 'open' ? goal.stage || 'open' : goal.status;
const byArea = goals => Map.groupBy(goals, area);

function sections(goals, prefs) {
  if (prefs.view === 'timeline') {
    const buckets = Map.groupBy(goals, stage);
    return Object.keys(stages).filter(key => buckets.has(key)).map(key => ({
      name: stages[key], goals: buckets.get(key), color: palette[key] || (key === 'next' ? '#b7abff' : '#95b8fe'),
    }));
  }
  if (prefs.grouped || prefs.view === 'progress') {
    return Array.from(byArea(goals), ([name, goals]) => ({ name, goals, color: '#c1b7ff' }));
  }
  return [{ goals }];
}

function counter(goals, native, showTasks) {
  if (native && !showTasks) return goals.length + (goals.length === 1 ? ' goal' : ' goals');
  if (native) {
    const open = goals.reduce((n, g) => n + g.tasks.length, 0);
    return open + (open === 1 ? ' open part' : ' open parts');
  }
  const done = goals.filter(g => g.status === 'done').length;
  return done + ' / ' + goals.length + ' goals done';
}

function meter(goals, x, y, width) {
  const done = goals.filter(g => g.status === 'done').length;
  return `<rect x="${x}" y="${y}" width="${width}" height="7" rx="3.5" fill="#41435c"/>
  <rect x="${x}" y="${y}" width="${width * done / goals.length}" height="7" rx="3.5" fill="#6ee2ba"/>`;
}

function progressRow(name, visible, all, native, showTasks) {
  const details = visible.find(g => g.status !== 'done') ?? visible[0];
  const tasks = all.flatMap(g => g.tasks);
  const checked = tasks.filter(t => t.done).length;
  const counts = showTasks && tasks.length && !native ? ` · ${checked}/${tasks.length} tasks done` : '';
  const right = native ? '' :
    Math.round(100 * all.filter(g => g.status === 'done').length / all.length) + '%';
  return `<path stroke="#343547" d="M28 0H772"/>
    <text x="28" y="30" font-size="19" font-weight="650">${shorten(name, 26)}</text>
    <text x="28" y="55" font-size="15" fill="#bfc0d6">${shorten(details.title, 51)}</text>
    <text x="720" y="30" text-anchor="end" fill="#d3d3e4" font-size="14">${counter(all, native, showTasks)}${counts}</text>
    <text x="772" y="54" text-anchor="end" font-size="15" fill="#80e1c3">${right}</text>
    ${native ? `<text x="720" y="54" text-anchor="end" font-size="14" fill="#bfc0d6">${showTasks ? counter(all, true, false) : ''}</text>` : meter(all, 491, 45, 229)}`;
}

function goalRow(goal, prefs, section, native) {
  const color = palette[goal.status];
  const open = goal.tasks.filter(t => !t.done).length;
  const counts = native ? open + (open === 1 ? ' task' : ' tasks') :
    (goal.tasks.length - open) + '/' + goal.tasks.length + ' tasks done';
  const tasks = prefs.tasks && goal.tasks.length ? counts : '';
  const timeline = prefs.view === 'timeline';
  const title = timeline && prefs.grouped ? area(goal) + ' · ' + goal.title : goal.title;
  return `<path stroke="#313244" d="M${timeline ? 59 : 28} 0H772"/>
    ${timeline ? `<path stroke="${section.color}" opacity=".55" stroke-width="2" d="M37 0V44"/>` : ''}
    <circle cx="37" cy="22" r="8" fill="#151624" stroke="${color}" stroke-width="2"/>
    ${goal.status === 'done' ? `<path stroke="${color}" stroke-width="2" fill="none" d="m33 22 3 3 5-6"/>` : ''}
    <text x="59" y="28" font-size="17" font-weight="500">${shorten(title, tasks ? 48 : 58)}</text>
    <text x="671" y="27" font-size="14" text-anchor="end" fill="#b8b9cd">${tasks}</text>
    <rect x="696" y="9" width="76" height="26" rx="13" fill="${color}" opacity=".12"/>
    <text x="734" y="27" font-size="14" font-weight="600" text-anchor="middle" fill="${color}">${labels[goal.status]}</text>`;
}

function releaseRows(releases) {
  const tagLength = Math.min(20, Math.max(...releases.map(r => Array.from(r.tag).length)));
  const x = 143 + tagLength * 9;
  const width = 659 - x;
  const content = releases.map(({ tag, title, publishedAt, prerelease }, index) => {
    const date = new Date(publishedAt).toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
    });
    const color = prerelease ? '#c7bbff' : '#ffbb8c';
    return `<g transform="translate(0 ${index * 36})" font-size="15">
      <path d="M29 11h9l8 8-8 8-9-9Z" fill="none" stroke="${color}" stroke-width="1.7" stroke-linejoin="round"/>
      <circle cx="34" cy="15.5" r="1.5" fill="${color}"/>
      <text x="55" y="24" fill="${color}" font-weight="600">${prerelease ? 'Preview' : 'Released'}</text>
      <text x="129" y="24" fill="${color}" font-family="ui-monospace, monospace" font-size="14" clip-path="url(#version)">${shorten(tag, tagLength)}</text>
      <text x="${x}" y="24" clip-path="url(#headline)">${shorten(title, Math.floor(width / 7.8))}</text>
      <text x="771" y="24" text-anchor="end" fill="#cdcde1" font-size="14">${date}</text>
    </g>`;
  });
  return `<defs>
    <clipPath id="version"><rect x="129" width="${x - 137}" height="36"/></clipPath>
    <clipPath id="headline"><rect x="${x}" width="${width}" height="36"/></clipPath>
    </defs>
    <rect x="18" width="764" height="${36 * releases.length + 2}" rx="8" fill="#2c293c"/>
    ${content.join('')}`;
}

export function svg(data, prefs = options()) {
  const { repo, goals, indexedAt, sha } = data;
  const native = data.format === 'rattle';
  const visible = goals.filter(g => !prefs.hideDone || g.status !== 'done').slice(0, prefs.top ? 10 : 12);
  const areas = byArea(goals);
  const rows = [];
  let end = 122;
  function add(content, height) {
    rows.push(`<g transform="translate(0 ${end})">${content}</g>`);
    end += height;
  }

  const releases = (data.releases ?? []).slice(0, prefs.releases);
  if (releases.length) add(releaseRows(releases), releases.length * 36 + 12);
  for (const section of sections(visible, prefs)) {
    const { name, goals: items, color } = section;
    if (prefs.view === 'progress') {
      add(progressRow(name, items, areas.get(name), native, prefs.tasks), 76);
      continue;
    }
    if (name) {
      const timeline = prefs.view === 'timeline';
      const all = timeline ? items : areas.get(name);
      const count = timeline ? items.length + (items.length === 1 ? ' goal' : ' goals') : counter(all, native, prefs.tasks);
      add(`<rect x="18" y="4" width="764" height="34" rx="6" fill="#25263b"/>
        <text x="29" y="27" font-size="16" font-weight="650" fill="${color}">${shorten(name, 38)}</text>
        ${!timeline && !native ? meter(all, 491, 18, 155) : ''}
        <text x="762" y="26" text-anchor="end" font-size="14" fill="#d4d4e8">${count}</text>`, 42);
    }
    for (const goal of items) add(goalRow(goal, prefs, section, native), 44);
  }
  if (!visible.length && !releases.length) add('<text x="28" y="25" font-size="16">No goals to display</text>', 42);
  if (visible.length && visible.length < goals.length) {
    add(`<text x="28" y="24" fill="#cdcde1" font-size="14">Showing ${visible.length} of ${goals.length} goals · Totals include hidden goals</text>`, 38);
  }

  const title = { progress: 'PROGRESS BY AREA', timeline: 'PROJECT TIMELINE', list: 'PROJECT ROADMAP' }[prefs.view];
  const description = [
    ...releases.map(r => (r.prerelease ? 'Preview ' : 'Released ') + r.tag + ' · ' + r.title + ' · ' + r.publishedAt.slice(0, 10)),
    ...visible.map(g => g.title + ' — ' + g.status),
  ];
  const caption = escape(repo + ' roadmap — ' + summary(data, prefs.tasks));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${end + 54}" viewBox="0 0 800 ${end + 54}" role="img" aria-labelledby="title desc">
  <title id="title">${caption}</title>
  <desc id="desc">${escape(description.join('. '))}</desc>
  <rect width="800" height="${end + 54}" rx="16" fill="#151624"/>
  ${horizon()}
  <g font-family="Inter, -apple-system, BlinkMacSystemFont, Arial, sans-serif" fill="#fafaff">
    <text x="28" y="32" font-size="12" font-weight="700" letter-spacing="2" fill="#ffb88a">${title}</text>
    <text x="27" y="67" font-size="27" font-weight="700">${shorten(repo, 29)}</text>
    <text x="28" y="96" font-size="16" fill="#cdcde1" xml:space="preserve">${summary(data, prefs.tasks)}</text>
    ${rows.join('')}
    <path stroke="#343547" d="M28 ${end}H772"/>
    <g font-size="14" fill="#a9a9c5">
      <text x="28" y="${end + 31}">Indexed ${indexedAt.slice(0, 16).replace('T', ' ')} UTC  ·  ${sha.slice(0, 8)}</text>
      <text x="772" y="${end + 31}" text-anchor="end" font-weight="600">roadmap.rattled.dev</text>
    </g>
  </g>
</svg>`;
}
