// Generate the same KV batch for local development, a first deployment or GitHub Actions.
import { projects } from './projects.mjs';
import { refresh } from './worker.mjs';

const batch = [];
for (const project of projects) {
  const data = await refresh({ put: (key, value) => batch.push({ key, value }) }, project, () => new Date());
  console.error(data.repo, data.ref, data.sha, data.goals.length, 'goals');
}
console.log(JSON.stringify(batch));
