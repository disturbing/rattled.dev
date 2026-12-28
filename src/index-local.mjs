// Generate the same KV batch for local development, a first deployment or GitHub Actions.
// It builds the Worker and lets its cron handler run once in local workerd, on a KV namespace in memory. So there is one indexer.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { unstable_readConfig } from 'wrangler';

const root = fileURLToPath(new URL('..', import.meta.url));
const { build, compatibility_date: compatibilityDate } = unstable_readConfig({ config: root + 'wrangler.jsonc' });
// Standard output is for the batch.
execFileSync(build.command, { cwd: root, shell: true, stdio: ['ignore', 2, 2] });

const server = new Miniflare(convertV4MiniflareOptions({
  modulesRoot: root,
  modules: [['ESModule', 'src/entry.mjs'], ['ESModule', 'build/shim.mjs'], ['ESModule', 'build/host.mjs'], ['CompiledWasm', 'build/app.wasm']]
    .map(([type, path]) => ({ type, path: root + path, contents: readFileSync(root + path) })),
  compatibilityDate,
  kvNamespaces: ['SNAPSHOTS'],
  handleStructuredLogs: ({ message }) => console.error(message),
}));
try {
  const worker = await server.getWorker();
  const { outcome } = await worker.scheduled({ cron: 'local' });
  if (outcome !== 'ok') throw Error('Not every project was indexed, so there is no batch');
  const storage = await server.getKVNamespace('SNAPSHOTS');
  const { keys } = await storage.list();
  console.log(JSON.stringify(await Promise.all(keys.map(async ({ name }) => ({ key: name, value: await storage.get(name) })))));
} finally {
  await server.dispose();
}
