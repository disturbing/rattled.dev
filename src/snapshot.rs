//! What is known of a project, and the JSON that KV has of it: `{"data":{..},"image":".."}`, as `JSON.stringify` writes it.

use crate::projects::Format;
use worker::{Error, JsonRef};

pub struct Task {
    pub title: String,
    pub done: bool,
    pub source: String,
}

/// Texts that are empty are left out of the JSON.
pub struct Goal {
    pub id: String,
    pub title: String,
    pub status: String,
    pub group: String,
    pub stage: String,
    pub tasks: Vec<Task>,
    /// The JSON has what follows the tasks in the order of the source.
    after_tasks: Vec<&'static str>,
}

impl Goal {
    pub fn new(id: &str, title: &str) -> Goal {
        Goal {
            id: String::from(id), title: String::from(title), status: String::new(), group: String::new(), stage: String::new(),
            tasks: Vec::new(), after_tasks: Vec::new(),
        }
    }

    pub fn set_status(&mut self, status: &str) {
        self.status = String::from(status);
        self.after_tasks.push("status");
    }

    pub fn set_group(&mut self, group: &str) {
        self.group = String::from(group);
        self.after_tasks.push("group");
    }

    pub fn set_stage(&mut self, stage: &str) {
        self.stage = String::from(stage);
        self.after_tasks.push("stage");
    }

    pub fn is_done(&self) -> bool {
        self.status == "done"
    }

    pub fn area(&self) -> &str {
        if self.group.is_empty() { "General" } else { &self.group }
    }
}

pub struct Release {
    pub tag: String,
    pub title: String,
    pub published_at: String,
    pub prerelease: bool,
}

pub struct Snapshot {
    pub repo: String,
    pub format: Format,
    pub sha: String,
    /// `HEAD`, or the preview branch.
    pub branch: String,
    pub indexed_at: String,
    pub goals: Vec<Goal>,
    /// Remember the source even if the index is empty or every part is excluded.
    pub source_index: bool,
    pub releases: Vec<Release>,
}

impl Snapshot {
    pub fn is_native(&self) -> bool {
        self.format == Format::Rattle
    }

    pub fn write(&self) -> String {
        let mut out = String::from("{\"version\":1");
        member(&mut out, ",", "repo", &self.repo);
        member(&mut out, ",", "format", if self.is_native() { "rattle" } else { "markdown" });
        if self.source_index {
            out.push_str(",\"sourceIndex\":true");
        }
        member(&mut out, ",", "sha", &self.sha);
        member(&mut out, ",", "ref", &self.branch);
        member(&mut out, ",", "indexedAt", &self.indexed_at);
        out.push_str(",\"goals\":[");
        for (index, goal) in self.goals.iter().enumerate() {
            write_goal(&mut out, if index == 0 { "{" } else { ",{" }, goal, self.is_native());
        }
        out.push_str("],\"releases\":[");
        for (index, release) in self.releases.iter().enumerate() {
            member(&mut out, if index == 0 { "{" } else { ",{" }, "tag", &release.tag);
            member(&mut out, ",", "title", &release.title);
            member(&mut out, ",", "publishedAt", &release.published_at);
            out.push_str(if release.prerelease { ",\"prerelease\":true}" } else { ",\"prerelease\":false}" });
        }
        out.push_str("]}");
        out
    }

    pub fn read(data: &str) -> Result<Snapshot, Error> {
        let data = JsonRef::parse(data)?;
        let mut goals = Vec::new();
        for item in list(&data, "goals") {
            let mut goal = Goal::new(text(item, "id")?, text(item, "title")?);
            goal.set_status(text(item, "status")?);
            goal.set_group(text(item, "group").unwrap_or(""));
            goal.set_stage(text(item, "stage").unwrap_or(""));
            for task in list(item, "tasks") {
                goal.tasks.push(Task { title: String::from(text(task, "title")?), done: is_true(task, "done"), source: String::from(text(task, "source").unwrap_or("")) });
            }
            goals.push(goal);
        }
        let mut releases = Vec::new();
        for item in list(&data, "releases") {
            releases.push(Release {
                tag: String::from(text(item, "tag")?),
                title: String::from(text(item, "title")?),
                published_at: String::from(text(item, "publishedAt")?),
                prerelease: is_true(item, "prerelease"),
            });
        }
        Ok(Snapshot {
            repo: String::from(text(&data, "repo")?),
            format: if text(&data, "format")? == "rattle" { Format::Rattle } else { Format::Markdown },
            sha: String::from(text(&data, "sha")?),
            branch: String::from(text(&data, "ref")?),
            indexed_at: String::from(text(&data, "indexedAt")?),
            goals,
            source_index: is_true(&data, "sourceIndex"),
            releases,
        })
    }
}

fn write_goal(out: &mut String, start: &str, goal: &Goal, is_native: bool) {
    member(out, start, "id", &goal.id);
    member(out, ",", "title", &goal.title);
    // Goal crates have always had their status here.
    if is_native {
        member(out, ",", "status", &goal.status);
    }
    out.push_str(",\"tasks\":[");
    for (index, task) in goal.tasks.iter().enumerate() {
        member(out, if index == 0 { "{" } else { ",{" }, "title", &task.title);
        if !task.source.is_empty() {
            member(out, ",", "source", &task.source);
        }
        out.push_str(if task.done { ",\"done\":true}" } else { ",\"done\":false}" });
    }
    out.push(']');
    for name in goal.after_tasks.iter() {
        match *name {
            "group" => member(out, ",", "group", &goal.group),
            "stage" => member(out, ",", "stage", &goal.stage),
            _ if is_native => {}
            _ => member(out, ",", "status", &goal.status),
        }
    }
    out.push('}');
}

fn member(out: &mut String, start: &str, name: &str, value: &str) {
    out.push_str(start);
    out.push('"');
    out.push_str(name);
    out.push_str("\":");
    quote(out, value);
}

/// Writes what `JSON.stringify` does. `Json::write` has \u0009 where that has \t.
fn quote(out: &mut String, text: &str) {
    out.push('"');
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            '\0'..='\u{1f}' => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

fn text<'a>(json: &'a JsonRef<'_>, name: &str) -> Result<&'a str, Error> {
    json.get(name).and_then(|value| value.as_text()).ok_or_else(|| Error(format!("The snapshot has no {name}")))
}

fn is_true(json: &JsonRef<'_>, name: &str) -> bool {
    json.get(name).and_then(|value| value.as_bool()).unwrap_or(false)
}

fn list<'a, 'b>(json: &'a JsonRef<'b>, name: &str) -> &'a [JsonRef<'b>] {
    match json.get(name) {
        Some(JsonRef::List(items)) => items,
        _ => &[],
    }
}

/// What KV has under a project's key.
pub struct Stored<'a> {
    pub data: &'a str,
    image: &'a str,
}

impl<'a> Stored<'a> {
    pub fn write(data: &Snapshot, image: &str) -> String {
        let mut out = String::from("{\"data\":");
        out.push_str(&data.write());
        member(&mut out, ",", "image", image);
        out.push('}');
        out
    }

    /// Takes the value apart without parsing it. Every quote within a text has a \ before it, so these can only be the names.
    pub fn split(value: &'a str) -> Option<Stored<'a>> {
        let (data, image) = value.strip_prefix("{\"data\":")?.split_once(",\"image\":")?;
        Some(Stored { data, image: image.strip_suffix('}')? })
    }

    /// The data's JSON, for the name that the repository has now, if that isn't the one it was indexed under.
    pub fn renamed(&self, repo: &str) -> Option<String> {
        let (before, after) = self.data.split_once("\"repo\":\"")?;
        let (indexed, after) = after.split_once('"')?;
        if indexed == repo { None } else { Some(format!("{before}\"repo\":\"{repo}\"{after}")) }
    }

    pub fn image(&self) -> Result<String, Error> {
        match JsonRef::parse(self.image)?.as_text() {
            Some(image) => Ok(String::from(image)),
            None => Err(Error(String::from("The snapshot has no image"))),
        }
    }
}
