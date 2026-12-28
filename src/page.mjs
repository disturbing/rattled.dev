import { projects } from './projects.mjs';
import { escape, summary, options } from './render.mjs';

const source = 'https://github.com/disturbing/rattled.dev';

function taskText({ done, title }) {
  const label = title.replace(/\[([^\[\]]+)\]\([^()]+\)/g, '$1').replaceAll('`', '');
  return escape((done ? '✓ ' : '○ ') + label);
}

function choices(name, legend, selected, items) {
  return `<fieldset><legend>${legend}</legend><div class="choices">${items.map(([value, label]) =>
    `<label><input type="radio" name="${name}" value="${value}" ${value === selected ? 'checked' : ''}><span>${label}</span></label>`
  ).join('')}</div></fieldset>`;
}

export function page(data, origin, prefs = options()) {
  const { repo, ref, sha, format, goals } = data;
  const base = origin + '/' + repo;
  const github = 'https://github.com/' + repo;
  const tree = github + '/tree/' + sha;
  const native = format === 'rattle';
  const query = new URLSearchParams();
  if (prefs.view !== 'list') query.set('view', prefs.view);
  if (prefs.releases !== 1) query.set('releases', prefs.releases);
  if (prefs.grouped && prefs.view !== 'progress') query.set('group', '1');
  if (prefs.top) query.set('top', '10');
  if (prefs.hideDone) query.set('hideDone', '1');
  if (!prefs.tasks) query.set('tasks', '0');
  const suffix = query.size ? '?' + query : '';
  const image = escape('/' + repo + '.svg' + suffix);
  const markdown = `[![${repo} roadmap](${base}.svg${suffix})](${base}${suffix})`;
  const checked = on => on ? 'checked' : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${repo} · Rattled roadmaps</title>
<link rel="stylesheet" href="/style.css?v=2"><script src="/copy.js?v=2" defer></script></head>
<body><header><a class="brand" href="/"><svg width="33" height="30" viewBox="0 0 33 30" aria-hidden="true"><circle cx="22" cy="9" r="8" fill="#ff915a"/><path fill="#242438" d="m0 26 11-19 7 11 5-7 10 15H0Z"/><path d="m5 25 6-10 7 11" fill="none" stroke="#fff" stroke-width="2.5"/></svg>rattled.dev</a><a href="${source}">GitHub ↗</a></header>
<main>
<div class="intro"><h1>Project roadmaps</h1><p>Track goals and releases, then add a live roadmap to your README.</p></div>
<nav aria-label="Projects">${projects.map(p => `<a href="/${p.repo}${escape(suffix)}" ${p.repo === repo ? 'aria-current="page"' : ''}>${p.repo.split('/')[1]}</a>`).join('')}</nav>
<section class="grid">
  <a class="preview" href="${image}"><img alt="${repo} · ${summary(data)}" src="${image}"></a>
  <aside>
    <h2>Customize your image</h2>
    <form id="controls" data-repo="${repo}">
      ${choices('view', 'Layout', prefs.view, [['list', 'Checklist'], ['progress', 'Progress'], ['timeline', 'Timeline']])}
      ${choices('releases', 'Recent releases', prefs.releases, [[0, 'Off'], [1, 'Latest'], [3, 'Last 3']])}
      ${data.releases?.length ? '' : '<p class="small">No releases in this snapshot.</p>'}
      <label><input type="checkbox" name="group" ${checked(prefs.grouped || prefs.view === 'progress')} ${prefs.view === 'progress' ? 'disabled' : ''}> Show groups</label>
      <label><input type="checkbox" name="top" ${checked(prefs.top)}> Top 10 goals</label>
      <label><input type="checkbox" name="hideDone" ${checked(prefs.hideDone)}> Hide completed goals</label>
      <label><input type="checkbox" name="tasks" ${checked(prefs.tasks)}> Show task counters</label>
    </form>
    <hr>
    <h3>README embed</h3>
    <textarea aria-label="Markdown embed" readonly spellcheck="false">${escape(markdown)}</textarea>
    <button id="copy" aria-live="polite">Copy Markdown</button>
    <div class="links"><a href="${image}">View SVG ↗</a><a href="/${repo}.json">JSON ↗</a></div>
  </aside>
</section>
<section class="source">
    <h3>Source</h3>
    <a href="${tree}/${native ? 'rattle/goals' : 'GOALS.md'}">${repo} ↗</a>
    <p class="small">${ref === 'HEAD' ? 'Default branch' : 'Preview · ' + escape(ref)} · <a href="${github}/commit/${sha}">${sha.slice(0,8)}</a></p>
    <a href="${github}/releases">Release notes ↗</a>
    <p class="small">Indexed ${data.indexedAt.slice(0,16).replace('T',' ')} UTC</p>
</section>
<section class="tasks"><h2>Goals and tasks</h2>
<p>${native ? 'Open parts come from each crate’s unproved list. Check claim branches before picking up work.' : 'Goal status comes from GOALS.md. Task counts include only explicit checkboxes.'}</p>
${goals.map(goal => {
    const folder = tree + '/rattle/goals/' + goal.id;
    return `<article><div><a href="${native ? folder : tree + '/GOALS.md'}">${escape(goal.title)} ↗</a><span>${goal.status}</span></div>
    ${goal.tasks.length ? `<ul>${goal.tasks.map(t => `<li>${native ? `<a href="${folder}/src/${t.title}.rt">${t.title}</a>` : taskText(t)}</li>`).join('')}</ul>` : ''}</article>`;
  }).join('')}
</section>
<footer><a href="${source}#add-a-project">Add your project ↗</a><a href="${source}/blob/main/FORMAT.md">Format guide ↗</a></footer>
</main></body></html>`;
}

export const copy = `
const button = document.querySelector('#copy');
const form = document.querySelector('#controls');
const fields = form.elements;
const repo = form.dataset.repo;
const base = location.origin + '/' + repo;
let grouped = fields.group.checked && !fields.group.disabled;
form.onchange = event => {
  if (event.target === fields.group) grouped = fields.group.checked;
  const view = fields.view.value;
  fields.group.disabled = view === 'progress';
  fields.group.checked = grouped || fields.group.disabled;
  const query = new URLSearchParams();
  if (view !== 'list') query.set('view', view);
  if (fields.releases && fields.releases.value !== '1') query.set('releases', fields.releases.value);
  if (grouped && view !== 'progress') query.set('group', '1');
  if (fields.top.checked) query.set('top', '10');
  if (fields.hideDone.checked) query.set('hideDone', '1');
  if (!fields.tasks.checked) query.set('tasks', '0');
  const suffix = query.size ? '?' + query : '';
  const image = base + '.svg' + suffix;
  const page = base + suffix;
  document.querySelector('img').src = image;
  document.querySelector('.preview').href = image;
  document.querySelector('.links a').href = image;
  document.querySelector('textarea').value = '[![' + repo + ' roadmap](' + image + ')](' + page + ')';
  for (const link of document.querySelectorAll('nav a')) link.search = suffix;
  history.replaceState(null, '', page);
  button.textContent = 'Copy Markdown';
};
form.onchange({ target: form });
button.onclick = async () => {
  const field = document.querySelector('textarea');
  try {
    await navigator.clipboard.writeText(field.value);
    button.textContent = '✓ Copied';
  } catch {
    field.select();
    button.textContent = 'Selected · use Ctrl/Cmd + C';
  }
};`;

export const css = `
*{box-sizing:border-box}body{background:#f9f8f5;color:#202032;margin:0;font:16px/1.5 -apple-system,BlinkMacSystemFont,Arial,sans-serif}
header,main{max-width:1184px;padding:0 32px;margin:auto}
header,footer,.links,article div,.brand{display:flex;justify-content:space-between;align-items:center;gap:12px}
header{height:80px;border-bottom:1px solid #e2e1df}a{color:inherit;font-weight:600;text-decoration:none}a:hover{text-decoration:underline}
.brand{font-size:22px;letter-spacing:-.9px;gap:8px}.intro{margin:48px 0 26px}h1,h2,h3,p{margin:0}h1{font-size:clamp(36px,5vw,58px);line-height:1.12;letter-spacing:-.055em}p{color:#5d5d71;margin-top:9px}
.intro p{font-size:18px}nav{display:flex;gap:6px;margin-bottom:20px;flex-wrap:wrap}
nav a{padding:8px 17px;font-size:15px;border-radius:22px;color:#585970;border:1px solid #dbdbe2}
nav a[aria-current]{background:#27273d;color:white;border-color:transparent}
.grid{display:grid;grid-template-columns:minmax(0,1fr) 296px;gap:28px;align-items:start}
img{display:block;width:100%;border-radius:16px;box-shadow:0 8px 20px #22224412}
aside{min-width:0;padding:22px;border-radius:16px;background:white;border:1px solid #e1dfdc;font-size:14px}
h2{font-size:21px;letter-spacing:-.035em}textarea{background:#f6f5fa;border:1px solid #e4e3eb;border-radius:8px;width:100%;margin:16px 0 10px;display:block;height:112px;padding:10px;font:12px/1.55 ui-monospace,monospace;word-break:break-all;resize:vertical;color:#3a3955}
button{cursor:pointer;background:#5343bb;color:white;font:inherit;font-weight:650;width:100%;padding:11px;border:none;border-radius:8px}button:hover{background:#392b9a}
.links{margin-top:14px;color:#5046a2}hr{border:0;border-top:1px solid #e7e5e3;margin:20px 0}h3{font-size:12px;text-transform:uppercase;letter-spacing:.1em;color:#686780;margin-bottom:5px}.small{margin-top:4px;font-size:13px}
form{display:grid;gap:10px;margin-top:14px}label{display:flex;align-items:center;gap:10px;cursor:pointer}
input{accent-color:#5442bd;margin:0;width:16px;height:16px}
fieldset{border:none;margin:0 0 3px;padding:0;min-width:0}legend{padding:0;margin-bottom:6px;font-weight:600}
.choices{display:grid;grid-template-columns:repeat(3,1fr);gap:2px;background:#f2f1f7;padding:4px;border-radius:10px}
.choices label{position:relative}.choices input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}
.choices span{width:100%;padding:7px 0;text-align:center;font-size:13px;font-weight:600;border-radius:7px;color:#5b5972}
.choices label:hover span{background:#e6e3f3}.choices input:checked+span{background:white;color:#4936b0;box-shadow:0 1px 4px #2a214229}
.choices input:focus-visible+span{outline:2px solid #5442bd;outline-offset:1px}
.source{display:flex;align-items:baseline;gap:10px 16px;flex-wrap:wrap;margin-top:22px;font-size:14px}
.source .small,.source h3{margin:0}
.tasks{max-width:796px;margin:40px 0}.tasks h2{font-size:28px}.tasks p{margin:4px 0 20px}
article{border-top:1px solid #dfdfdf;padding:16px 0;overflow-wrap:anywhere}article span{font-size:14px;color:#65657c}ul{display:flex;gap:8px;flex-wrap:wrap;list-style:none;margin:10px 0 0;padding:0}li{padding:4px 9px;border-radius:5px;background:#ebe9f7;color:#564597;font:13px/1.5 ui-monospace,monospace}
footer{border-top:1px solid #dfdfdf;padding:24px 0 44px;font-size:14px}
@media(max-width:900px){.grid{grid-template-columns:minmax(0,1fr);gap:18px}header,main{padding:0 18px}header{height:64px}.intro{margin-top:30px}.intro p{font-size:16px}textarea{height:126px}.tasks{margin:30px 0}}
`;
