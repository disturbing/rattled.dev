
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
};