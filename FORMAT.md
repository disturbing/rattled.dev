# Roadmap format v1

A project chooses one source format. Use UTF-8 and keep each input below
128 KiB. The indexer reads public files as data. It never runs build targets,
shell commands or Markdown HTML.

## GOALS.md

Use `format: 'markdown'` for a root-level file on the default branch.

```md
# Goals

## G-001: Run the compiler on a clean machine
- status: active
- scope: bin, test
- why: A first build should install the pinned compiler automatically.

- [x] Verify the archive
- [ ] Test the first build

## G-002: Document supported platforms
- status: open
```

- Use 1–100 level-two headings in priority order. Each has a unique `G-` ID
  followed by digits, a colon, a space and a plain-text title.
- Give each heading exactly one `- status:` line with `open`, `active`, `paused` or `done`.
- Top-level `- [ ]` and `- [x]` items are tasks. Goal status is explicit.
  Checking every box does not close a goal. Only unchecked items count as open tasks.
- Other prose, fenced code examples and fields like `check`, `scope` and `why` are ignored.
  Use plain text for display. Inline Markdown is shown literally.
- See [rattle-cloudflare](https://roadmap.rattled.dev/disturbing/rattle-cloudflare) for an example.

## Rattle goal crates

Use `format: 'rattle'` for [Rattle's native convention](https://github.com/disturbing/rattle/blob/main/skills/goals/SKILL.md).
Each directory under `rattle/goals/` represents a goal. Its `BUILD.bazel`
has one literal list on a line starting with `unproved`, for example

```python
rattle_library(
    name = "edit_cycle_goal",
    unproved = ["latency", "trait_edits"],
)
```

Use simple identifier names and a maximum of 30 goal directories per project.
Open tasks are modules in the list. A claim can reserve an open part, so check
claim branches before starting. The index does not track claims, infer proof
results or include draft PRs. An empty list is shown as done. Removed crates
disappear from the snapshot, so the card gives counts without a historical
completion percentage. Goals sort by directory name.

## JSON

The versioned public object has `version` (1), `repo`, `format`, `ref` (`HEAD`
or a configured preview branch), `sha`, `indexedAt` (UTC ISO 8601) and `goals`.
Every goal has `id`, `title`, `status` and `tasks`. Each task has `title` and
a boolean `done`. See [the current snapshot](https://roadmap.rattled.dev/disturbing/rattle.json).
