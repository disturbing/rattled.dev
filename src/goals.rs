//! Reads goals from public files, as data.

use crate::snapshot::{Goal, Task};
use crate::text::{ends_line, first_line, is_space, lines, trim};
use worker::{Error, JsonRef};

pub fn wrong(why: &str, what: &str) -> Error {
    Error(format!("{why}{what}"))
}

pub fn markdown(source: &str) -> Result<Vec<Goal>, Error> {
    let mut goals: Vec<Goal> = Vec::new();
    let mut fence = "";
    for line in lines(source) {
        if !fence.is_empty() {
            if trim(line).starts_with(fence) {
                fence = "";
            }
            continue;
        }
        fence = opening(line);
        if !fence.is_empty() {
            continue;
        }
        if line.starts_with("## ") {
            let Some((id, title)) = heading(line) else {
                return Err(wrong("Expected ## G-001: Title", ""));
            };
            if goals.iter().any(|goal| goal.id == id) {
                return Err(wrong("Duplicate goal ", id));
            }
            goals.push(Goal::new(id, title));
            continue;
        }
        let Some(goal) = goals.last_mut() else { continue };
        if let Some(status) = line.strip_prefix("- status:") {
            let status = trim(status);
            if !goal.status.is_empty() || !matches!(status, "open" | "active" | "paused" | "done") {
                return Err(wrong("Invalid status for ", &goal.id));
            }
            goal.set_status(status);
        } else if let Some(group) = line.strip_prefix("- group:") {
            let group = field(group);
            if !goal.group.is_empty() || group.is_empty() || units(group) > 48 {
                return Err(wrong("Invalid group for ", &goal.id));
            }
            goal.set_group(group);
        } else if let Some(stage) = line.strip_prefix("- stage:") {
            let stage = field(stage);
            if !goal.stage.is_empty() || !matches!(stage, "next" | "later") {
                return Err(wrong("Invalid stage for ", &goal.id));
            }
            goal.set_stage(stage);
        } else if let Some(task) = task(line) {
            goal.tasks.push(task);
        }
    }
    if goals.is_empty() || goals.len() > 100 || goals.iter().any(|goal| goal.status.is_empty()) {
        return Err(wrong("Missing goals, missing status or over 100 goals", ""));
    }
    Ok(goals)
}

/// The backticks or tildes that start a code block here, or nothing.
fn opening(line: &str) -> &str {
    let text = line.trim_start_matches(' ');
    let rest = if text.starts_with('`') { text.trim_start_matches('`') } else { text.trim_start_matches('~') };
    let fence = text.strip_suffix(rest).unwrap_or("");
    if fence.len() < 3 || line.starts_with("    ") { "" } else { fence }
}

/// The ID and the title in `## G-001: Title`.
fn heading(line: &str) -> Option<(&str, &str)> {
    let (id, title) = line.strip_prefix("## ")?.split_once(':')?;
    let number = id.strip_prefix("G-")?;
    let rest = title.trim_start_matches(is_space);
    let is_valid = !number.is_empty() && number.bytes().all(|digit| digit.is_ascii_digit())
        && rest.len() < title.len() && !rest.is_empty() && !rest.contains(ends_line);
    if is_valid { Some((id, trim(rest))) } else { None }
}

/// The length in JavaScript.
fn units(text: &str) -> usize {
    text.chars().fold(0usize, |sum, c| sum.saturating_add(c.len_utf16()))
}

fn field(text: &str) -> &str {
    trim(first_line(text))
}

fn task(line: &str) -> Option<Task> {
    let (mark, title) = line.strip_prefix("- [")?.split_once("] ")?;
    let title = first_line(title);
    if title.is_empty() || !matches!(mark, " " | "x" | "X") {
        return None;
    }
    Some(Task { title: String::from(title), done: mark != " ", source: String::new() })
}

fn is_word(text: &str) -> bool {
    text.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
}

pub fn is_identifier(text: &str) -> bool {
    is_word(text) && !text.is_empty() && !text.starts_with(|c: char| c.is_ascii_digit())
}

/// Only literal lists are supported. Never evaluate Starlark or shell commands.
pub fn rattle(id: &str, build: &str) -> Result<Goal, Error> {
    if !is_identifier(id) {
        return Err(wrong("Invalid crate name", ""));
    }
    let build = without_comments(build);
    let Some(list) = only_list(&build) else {
        return Err(wrong("Expected a single literal unproved list in ", id));
    };
    let list = trim(list);
    let list = trim(list.strip_suffix(',').unwrap_or(list));
    let mut tasks: Vec<Task> = Vec::new();
    if !list.is_empty() {
        for entry in list.split(',') {
            let Some(title) = quoted(trim(entry)) else {
                return Err(wrong("Invalid part in ", id));
            };
            tasks.push(Task { title: String::from(title), done: false, source: String::new() });
        }
    }
    let mut titles: Vec<&str> = tasks.iter().map(|task| task.title.as_str()).collect();
    titles.sort();
    titles.dedup();
    if titles.len() < tasks.len() {
        return Err(wrong("Duplicate parts in ", id));
    }
    let mut goal = Goal::new(id, &name(id));
    goal.set_status(if tasks.is_empty() { "done" } else { "open" });
    goal.tasks = tasks;
    Ok(goal)
}

fn quoted(entry: &str) -> Option<&str> {
    let quote = if entry.starts_with('\'') { '\'' } else { '"' };
    let title = entry.strip_prefix(quote)?.strip_suffix(quote)?;
    if is_identifier(title) { Some(title) } else { None }
}

/// `arm64_branches` is ARM64 branches.
fn name(id: &str) -> String {
    let (first, rest) = match id.split_once('_') {
        Some((first, rest)) => (first, format!(" {}", rest.replace('_', " "))),
        None => (id, String::new()),
    };
    let first = match first {
        "arm64" => String::from("ARM64"),
        "utf8" => String::from("UTF-8"),
        _ => {
            let mut letters = first.chars();
            letters.next().map(|c| c.to_ascii_uppercase()).into_iter().chain(letters).collect()
        }
    };
    first + &rest
}

/// Leaves out what follows a # on its line.
fn without_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_comment = false;
    for c in text.chars() {
        in_comment = !ends_line(c) && (in_comment || c == '#');
        if !in_comment {
            out.push(c);
        }
    }
    out
}

/// What is between the brackets of `unproved = [..]`, if there is exactly one that starts a line and ends before a , or a ).
fn only_list(text: &str) -> Option<&str> {
    let mut found = None;
    let mut rest = text;
    // Whether only white space is between the start of a line and `rest`.
    let mut starts_line = true;
    while let Some((before, after)) = rest.split_once("unproved") {
        let indent = before.trim_end_matches(is_space);
        let begins = if indent.is_empty() && starts_line {
            true
        } else {
            before.strip_prefix(indent).unwrap_or("").contains(ends_line)
        };
        starts_line = false;
        rest = after;
        if !begins {
            continue;
        }
        if let Some((list, tail)) = list(after) {
            if found.is_some() {
                return None;
            }
            found = Some(list);
            rest = tail;
        }
    }
    found
}

fn list(text: &str) -> Option<(&str, &str)> {
    let text = text.trim_start_matches(is_space).strip_prefix('=')?.trim_start_matches(is_space).strip_prefix('[')?;
    let (list, tail) = text.split_once(']')?;
    let tail = tail.trim_start_matches(is_space);
    if tail.starts_with(',') || tail.starts_with(')') { Some((list, tail)) } else { None }
}

/// Convert the source index to the site's snapshot. No executable check or URL comes from it.
pub fn source(text: &str) -> Result<Vec<Goal>, Error> {
    let index = JsonRef::parse(text)?;
    if !matches!(index.get("version"), Some(JsonRef::Number(n)) if *n == "1") {
        return Err(wrong("Unsupported source roadmap version", ""));
    }
    let Some(JsonRef::List(rows)) = index.get("parts") else {
        return Err(wrong("Missing source roadmap parts", ""));
    };
    let mut result: Vec<Goal> = Vec::new();
    let mut seen: Vec<String> = Vec::new();
    for row in rows.iter() {
        let read = |key: &str| row.get(key).and_then(|value| value.as_text()).unwrap_or("");
        let id = read("id");
        let Some((group, part)) = id.split_once('.') else { return Err(wrong("Bad part ", id)) };
        let small = part.strip_prefix("G-").is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()));
        let file = read("file");
        let gate = read("gate");
        let Some(JsonRef::Number(line)) = row.get("line") else { return Err(wrong("Missing source line ", id)) };
        if !is_identifier(group) || !(if group == "small" { small } else { is_identifier(part) })
            || seen.iter().any(|key| key == id) || read("claim") != format!("claim.{id}")
            || !file.ends_with(".rt") || file.split('/').any(|it| matches!(it, "" | "." | ".."))
            || !file.bytes().all(|b| b.is_ascii_alphanumeric() || b"-._/".contains(&b))
            || !line.parse::<u32>().is_ok_and(|n| n > 0)
            || !matches!(gate, "open" | "person" | "paused" | "excluded") || trim(read("title")).is_empty()
        {
            return Err(wrong("Invalid source part ", id));
        }
        seen.push(String::from(id));
        if gate == "excluded" {
            continue;
        }
        if !result.iter().any(|g| g.id == group) {
            let mut goal = Goal::new(group, &name(group));
            goal.set_status("paused");
            result.push(goal);
        }
        if let Some(goal) = result.iter_mut().find(|g| g.id == group) {
            if gate != "paused" {
                goal.status = String::from("open");
            }
            let suffix = match gate { "person" => " (human review)", "paused" => " (paused)", _ => "" };
            goal.tasks.push(Task {
                title: format!("{part} · {}{suffix}", read("title")),
                done: false,
                source: format!("{file}#L{line}"),
            });
        }
    }
    Ok(result)
}
