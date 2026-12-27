const identifier = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export function markdown(source) {
  const goals = [];
  let goal, fence;
  for (const line of source.split(/\r?\n/)) {
    if (fence) {
      if (line.trim().startsWith(fence)) fence = null;
      continue;
    }
    fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) continue;
    if (line.startsWith('## ')) {
      const heading = /^## (G-\d+):\s+(.+)$/.exec(line);
      if (!heading || !heading[2].trim()) throw Error('Expected ## G-001: Title');
      const [, id, title] = heading;
      if (goals.some(g => g.id === id)) throw Error('Duplicate goal ' + id);
      goal = { id, title: title.trim(), tasks: [] };
      goals.push(goal);
    } else if (goal && line.startsWith('- status:')) {
      const status = line.slice(9).trim();
      if (goal.status || !['open', 'active', 'paused', 'done'].includes(status)) {
        throw Error('Invalid status for ' + goal.id);
      }
      goal.status = status;
    } else if (goal && /^- (group|stage):/.test(line)) {
      const [, key, value] = /^- (group|stage):(.*)/.exec(line);
      const field = value.trim();
      if (goal[key] || !field || field.length > 48 || (key === 'stage' && !['next', 'later'].includes(field))) {
        throw Error('Invalid ' + key + ' for ' + goal.id);
      }
      goal[key] = field;
    } else if (goal) {
      const task = /^- \[([ xX])\] (.+)/.exec(line);
      if (task) goal.tasks.push({ title: task[2], done: task[1] !== ' ' });
    }
  }
  if (!goals.length || goals.length > 100 || goals.some(g => !g.status)) throw Error('Missing goals, missing status or over 100 goals');
  return goals;
}

// Only literal lists are supported. Never evaluate Starlark or shell commands.
export function rattle(id, build) {
  if (!identifier.test(id)) throw Error('Invalid crate name');
  const text = build.replace(/#.*/g, '');
  const matches = [...text.matchAll(/^\s*unproved\s*=\s*\[([^\]]*)\]\s*(?=,|\))/gm)];
  if (matches.length !== 1) throw Error('Expected a single literal unproved list in ' + id);
  const entries = matches[0][1].trim().replace(/,$/, '').trim();
  const tasks = entries ? entries.split(',').map(entry => {
    const title = /^(["'])(\w+)\1$/.exec(entry.trim())?.[2];
    if (!title || !identifier.test(title)) throw Error('Invalid part in ' + id);
    return { title, done: false };
  }) : [];
  if (new Set(tasks.map(t => t.title)).size !== tasks.length) throw Error('Duplicate parts in ' + id);
  const title = id.replaceAll('_', ' ').replace(/^arm64\b/, 'ARM64').replace(/^utf8\b/, 'UTF-8').replace(/^./, c => c.toUpperCase());
  return { id, title, status: tasks.length ? 'open' : 'done', tasks };
}
