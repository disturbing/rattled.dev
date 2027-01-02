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
- group: Developer tools
- scope: bin, test
- why: A first build should install the pinned compiler automatically.

- [x] Verify the archive
- [ ] Test the first build

## G-002: Document supported platforms
- status: open
- group: Developer tools
- stage: next
```

- Use 1–100 level-two headings in priority order. Each has a unique `G-` ID
  followed by digits, a colon, a space and a plain-text title.
- Give each heading exactly one `- status:` line with `open`, `active`, `paused` or `done`.
- Top-level `- [ ]` and `- [x]` items are tasks. Goal status is explicit.
  Checking every box does not close a goal. Only unchecked items count as open tasks.
- Other prose, fenced code examples and fields like `check`, `scope` and `why` are ignored.
  Use plain text for display. Inline Markdown is shown literally.
- See [rattle-cloudflare](https://roadmap.rattled.dev/disturbing/rattle-cloudflare) for an example.

## Sections and progress

- `- group: Developer tools` assigns a goal to a named area. Group names are
  case-sensitive and up to 48 characters. Missing groups appear under General.
  Groups and their goals follow their first appearance in the selected list.
- `- stage: next` or `- stage: later` places open goals on the timeline.
  Without a stage they stay Open. Status overrides the planned stage.
  Done goals appear under Done, active under Now, and paused under Paused.
- The bar divides the number of done goals by the number of goals in that
  area. Each goal has equal weight. Checkbox totals are independent, so a
  partially checked task list never changes a goal's status or percentage.
- Hiding completed goals happens before limiting the selection to 10 or 12.
  The checklist and timeline then group the selection. The area summary shows
  the first unfinished goal in the selection, or a completed one if all are
  done. Area and project totals always cover the entire snapshot.
  Timeline stage counts refer to visible goals.
- For native crates, optional `groups` in [the registry](src/projects.rs)
  maps crate IDs to display areas. Only editors assign areas. Open parts and
  goal names come from the project itself.

## Rattle source index

For a registered Rattle project, the worker reads `roadmap.json` from the resolved commit. Version 1 contains a `parts` array. Each part carries its stable ID, claim base, title, gate, package file and one-based line number. The worker groups parts by goal, marks human and paused work, omits excluded entries and links each displayed part to that revision. A source entry never grants a claim.

A missing index (HTTP 404) selects the older reader below. A failed download or malformed index leaves the last good snapshot intact. A registry entry is still required for every public project.

## Rattle goal crates

Use `format: 'rattle'` for [Rattle's native convention](https://github.com/disturbing/Rattled/blob/main/skills/goals/SKILL.md).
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
Every goal has `id`, `title`, `status` and `tasks`. Fields `group` and `stage` are optional. Each task has `title` and
a boolean `done`. A snapshot from a generated roadmap also has
`sourceIndex: true`, even when there are no visible parts. Its tasks include
`source`, the package file and line relative to the indexed commit, for example
`rattle/compiler/backend/windows/goals.rt#L8`.
See [the current snapshot](https://roadmap.rattled.dev/disturbing/Rattled.json).
