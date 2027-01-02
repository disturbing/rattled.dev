//! Writes a project's page.

use crate::projects::PROJECTS;
use crate::render::{Options, View, minute, start, summary};
use crate::snapshot::{Goal, Snapshot, Task};
use crate::text::{escape, unlink};

const SOURCE: &str = "https://github.com/disturbing/rattled.dev";

pub const SCRIPT: &str = include_str!("copy.js");
pub const STYLE: &str = include_str!("style.css");

fn task_text(task: &Task) -> String {
    let label = unlink(&task.title, true).replace('`', "");
    escape(&format!("{} {label}", if task.done { '✓' } else { '○' }))
}

fn choices(name: &str, legend: &str, selected: &str, items: &[(&str, &str)]) -> String {
    let mut out = format!(r#"<fieldset><legend>{legend}</legend><div class="choices">"#);
    for (value, label) in items.iter() {
        let checked = checked(*value == selected);
        out.push_str(&format!(r#"<label><input type="radio" name="{name}" value="{value}" {checked}><span>{label}</span></label>"#));
    }
    out.push_str("</div></fieldset>");
    out
}

fn checked(on: bool) -> &'static str {
    if on { "checked" } else { "" }
}

/// The query that asks for these options.
fn query(options: &Options) -> String {
    let mut query = String::new();
    let mut set = |name: &str, value: &str, on: bool| {
        if on {
            query.push(if query.is_empty() { '?' } else { '&' });
            query.push_str(name);
            query.push('=');
            query.push_str(value);
        }
    };
    set("view", view(options), options.view != View::List);
    set("releases", releases(options), options.releases != 1);
    set("group", "1", options.grouped && options.view != View::Progress);
    set("top", "10", options.top);
    set("hideDone", "1", options.hide_done);
    set("tasks", "0", !options.tasks);
    query
}

fn view(options: &Options) -> &'static str {
    match options.view {
        View::List => "list",
        View::Progress => "progress",
        View::Timeline => "timeline",
    }
}

fn releases(options: &Options) -> &'static str {
    match options.releases {
        0 => "0",
        3 => "3",
        _ => "1",
    }
}

fn article(goal: &Goal, tree: &str, is_native: bool, source_link: &str) -> String {
    let folder = format!("{tree}/rattle/goals/{}", goal.id);
    let link = if is_native && goal.tasks.iter().all(|t| t.source.is_empty()) { folder.as_str() } else { source_link };
    let mut tasks = String::new();
    if !goal.tasks.is_empty() {
        tasks.push_str("<ul>");
        for task in goal.tasks.iter() {
            tasks.push_str("<li>");
            if is_native && !task.source.is_empty() {
                let blob = tree.replace("/tree/", "/blob/");
                tasks.push_str(&format!(r#"<a href="{blob}/{}">{}</a>"#, escape(&task.source), escape(&task.title)));
            } else if is_native {
                tasks.push_str(&format!(r#"<a href="{folder}/src/{0}.rt">{0}</a>"#, task.title));
            } else {
                tasks.push_str(&task_text(task));
            }
            tasks.push_str("</li>");
        }
        tasks.push_str("</ul>");
    }
    format!(r#"<article><div><a href="{link}">{} ↗</a><span>{}</span></div>
    {tasks}</article>"#, escape(&goal.title), goal.status)
}

pub fn page(data: &Snapshot, origin: &str, options: &Options) -> String {
    let repo = &data.repo;
    let github = format!("https://github.com/{repo}");
    let tree = format!("{github}/tree/{}", data.sha);
    let is_native = data.is_native();
    let query = query(options);
    let suffix = escape(&query);
    let image = format!("/{repo}.svg{suffix}");
    let markdown = escape(&format!("[![{repo} roadmap]({origin}/{repo}.svg{query})]({origin}/{repo}{query})"));

    let mut projects = String::new();
    for project in PROJECTS.iter() {
        let current = if project.repo == repo { r#"aria-current="page""# } else { "" };
        let name = project.repo.split_once('/').map_or("", |(_, name)| name);
        projects.push_str(&format!(r#"<a href="/{}{suffix}" {current}>{name}</a>"#, project.repo));
    }
    let layouts = choices("view", "Layout", view(options), &[("list", "Checklist"), ("progress", "Progress"), ("timeline", "Timeline")]);
    let counts = choices("releases", "Recent releases", releases(options), &[("0", "Off"), ("1", "Latest"), ("3", "Last 3")]);
    let note = if data.releases.is_empty() { r#"<p class="small">No releases in this snapshot.</p>"# } else { "" };
    let is_progress = options.view == View::Progress;
    let grouped = checked(options.grouped || is_progress);
    let fixed = if is_progress { "disabled" } else { "" };
    let (top, hide_done, tasks) = (checked(options.top), checked(options.hide_done), checked(options.tasks));
    let source = data.source_index || data.goals.iter().any(|g| g.tasks.iter().any(|t| !t.source.is_empty()));
    let source_link = if source {
        format!("{github}/blob/{}/ROADMAP.md", data.sha)
    } else if is_native {
        format!("{tree}/rattle/goals")
    } else {
        format!("{tree}/GOALS.md")
    };
    let branch = if data.branch == "HEAD" { String::from("Default branch") } else { format!("Preview · {}", escape(&data.branch)) };
    let explanation = if source {
        "Open parts come from package source. Check review gates and live claim branches before picking up work."
    } else if is_native {
        "Open parts come from each crate’s unproved list. Check claim branches before picking up work."
    } else {
        "Goal status comes from GOALS.md. Task counts include only explicit checkboxes."
    };
    let mut goals = String::new();
    for goal in data.goals.iter() {
        goals.push_str(&article(goal, &tree, is_native, &source_link));
    }
    let (summary, sha, commit, indexed) = (summary(data, true), &data.sha, start(&data.sha), minute(&data.indexed_at));
    format!(r##"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{repo} · Rattled roadmaps</title>
<link rel="stylesheet" href="/style.css?v=2"><script src="/copy.js?v=2" defer></script></head>
<body><header><a class="brand" href="/"><svg width="33" height="30" viewBox="0 0 33 30" aria-hidden="true"><circle cx="22" cy="9" r="8" fill="#ff915a"/><path fill="#242438" d="m0 26 11-19 7 11 5-7 10 15H0Z"/><path d="m5 25 6-10 7 11" fill="none" stroke="#fff" stroke-width="2.5"/></svg>rattled.dev</a><a href="{SOURCE}">GitHub ↗</a></header>
<main>
<div class="intro"><h1>Project roadmaps</h1><p>Track goals and releases, then add a live roadmap to your README.</p></div>
<nav aria-label="Projects">{projects}</nav>
<section class="grid">
  <a class="preview" href="{image}"><img alt="{repo} · {summary}" src="{image}"></a>
  <aside>
    <h2>Customize your image</h2>
    <form id="controls" data-repo="{repo}">
      {layouts}
      {counts}
      {note}
      <label><input type="checkbox" name="group" {grouped} {fixed}> Show groups</label>
      <label><input type="checkbox" name="top" {top}> Top 10 goals</label>
      <label><input type="checkbox" name="hideDone" {hide_done}> Hide completed goals</label>
      <label><input type="checkbox" name="tasks" {tasks}> Show task counters</label>
    </form>
    <hr>
    <h3>README embed</h3>
    <textarea aria-label="Markdown embed" readonly spellcheck="false">{markdown}</textarea>
    <button id="copy" aria-live="polite">Copy Markdown</button>
    <div class="links"><a href="{image}">View SVG ↗</a><a href="/{repo}.json">JSON ↗</a></div>
  </aside>
</section>
<section class="source">
    <h3>Source</h3>
    <a href="{source_link}">{repo} ↗</a>
    <p class="small">{branch} · <a href="{github}/commit/{sha}">{commit}</a></p>
    <a href="{github}/releases">Release notes ↗</a>
    <p class="small">Indexed {indexed} UTC</p>
</section>
<section class="tasks"><h2>Goals and tasks</h2>
<p>{explanation}</p>
{goals}
</section>
<footer><a href="{SOURCE}#add-a-project">Add your project ↗</a><a href="{SOURCE}/blob/main/FORMAT.md">Format guide ↗</a></footer>
</main></body></html>"##)
}
