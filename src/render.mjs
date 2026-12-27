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

export function summary({ goals, format }) {
  const done = goals.filter(g => g.status === 'done').length;
  const tasks = goals.reduce((n, g) => n + g.tasks.filter(t => !t.done).length, 0);
  const count = format === 'rattle' ? goals.length + ' goals' : done + ' of ' + goals.length + ' goals done';
  return count + '  ·  ' + tasks + ' open ' + (tasks === 1 ? 'task' : 'tasks');
}

export function svg(data) {
  const { repo, goals, indexedAt, sha } = data;
  const rows = goals.slice(0, 12);
  const more = goals.length - rows.length;
  const end = 122 + rows.length * 44 + (more ? 38 : 0);
  const caption = escape(repo + ' roadmap — ' + summary(data));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${end + 54}" viewBox="0 0 800 ${end + 54}" role="img" aria-labelledby="title desc">
  <title id="title">${caption}</title>
  <desc id="desc">${rows.map(g => escape(g.title + ' — ' + g.status)).join('. ')}</desc>
  <rect width="800" height="${end + 54}" rx="16" fill="#151624"/>
  ${horizon()}
  <g font-family="Inter, -apple-system, BlinkMacSystemFont, Arial, sans-serif" fill="#fafaff">
    <text x="28" y="32" font-size="12" font-weight="700" letter-spacing="2" fill="#ffb88a">PROJECT ROADMAP</text>
    <text x="27" y="67" font-size="27" font-weight="700">${shorten(repo, 29)}</text>
    <text x="28" y="96" font-size="16" fill="#cdcde1" xml:space="preserve">${summary(data)}</text>
    ${rows.map((goal, i) => {
      const color = palette[goal.status];
      const open = goal.tasks.filter(t => !t.done).length;
      const tasks = open ? open + (open === 1 ? ' task' : ' tasks') : '';
      return `<g transform="translate(0 ${122 + i * 44})">
        <path stroke="#313244" d="M28 0H772"/>
        <circle cx="37" cy="22" r="8" fill="none" stroke="${color}" stroke-width="2"/>
        ${goal.status === 'done' ? `<path stroke="${color}" stroke-width="2" fill="none" d="m33 22 3 3 5-6"/>` : ''}
        <text x="59" y="28" font-size="17" font-weight="500">${shorten(goal.title, 51)}</text>
        <text x="668" y="27" font-size="14" text-anchor="end" fill="#b8b9cd">${tasks}</text>
        <rect x="696" y="9" width="76" height="26" rx="13" fill="${color}" opacity=".12"/>
        <text x="734" y="27" font-size="14" font-weight="600" text-anchor="middle" fill="${color}">${labels[goal.status]}</text>
      </g>`;
    }).join('')}
    ${more ? `<text x="29" y="${end - 12}" fill="#cdcde1" font-size="15">+ ${more} more goals</text>` : ''}
    <path stroke="#343547" d="M28 ${end}H772"/>
    <g font-size="14" fill="#a9a9c5">
      <text x="28" y="${end + 31}">Indexed ${indexedAt.slice(0, 16).replace('T', ' ')} UTC  ·  ${sha.slice(0, 8)}</text>
      <text x="772" y="${end + 31}" text-anchor="end" font-weight="600">roadmap.rattled.dev</text>
    </g>
  </g>
</svg>`;
}
