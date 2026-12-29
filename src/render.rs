//! Draws a snapshot as SVG.

use crate::snapshot::{Goal, Release, Snapshot};
use crate::text::{escape, shorten};
use crate::url::Url;

#[derive(Clone, Copy, PartialEq)]
pub enum View {
    List,
    Progress,
    Timeline,
}

/// What a visitor can choose about an image, in the page's URL and in the image's own.
#[derive(Clone, Copy, PartialEq)]
pub struct Options {
    pub view: View,
    pub releases: usize,
    pub grouped: bool,
    pub top: bool,
    pub hide_done: bool,
    pub tasks: bool,
}

impl Options {
    /// The image that is stored with each snapshot.
    pub const USUAL: Options = Options { view: View::List, releases: 1, grouped: false, top: false, hide_done: false, tasks: true };

    pub fn read(url: &Url) -> Options {
        Options {
            view: if url.has("view", "progress") {
                View::Progress
            } else if url.has("view", "timeline") {
                View::Timeline
            } else {
                View::List
            },
            releases: if url.has("releases", "0") { 0 } else if url.has("releases", "3") { 3 } else { 1 },
            grouped: url.has("group", "1"),
            top: url.has("top", "10"),
            hide_done: url.has("hideDone", "1"),
            tasks: !url.has("tasks", "0"),
        }
    }
}

const HORIZON: &str = r##"<g aria-hidden="true">
    <defs><linearGradient id="dusk" x1="0" x2="1"><stop stop-color="#151624"/><stop offset="1" stop-color="#383153"/></linearGradient>
    <linearGradient id="sun" x2="0" y2="1"><stop stop-color="#ffdb99"/><stop offset="1" stop-color="#ff8363"/></linearGradient></defs>
    <path fill="url(#dusk)" d="M310 0H784Q800 0 800 16V116H310Z"/>
    <circle cx="672" cy="54" r="48" fill="#ffa280" opacity=".08"/>
    <circle cx="672" cy="54" r="34" fill="url(#sun)"/>
    <path stroke="#ffe4bf" stroke-width="1.7" d="M532 19v8m-4-4h8m201-10v6m-3-3h6M593 13v2m-100 27v2m282-17v2m-215 9v2"/>
    <path d="M350 116 430 89 458 91 535 49 567 62 628 28 667 49 716 38 800 68V116Z" fill="#413b61"/><path d="M390 116 482 85 522 92 615 55 662 71 748 29 800 49V116Z" fill="#675888"/><path d="M380 116 502 99 560 73 596 82 645 62 687 80 742 64 800 78V116Z" fill="#393452"/><path d="M440 116 536 95 577 101 689 73 730 86 800 61V116Z" fill="#232239"/>
    <path fill="#151624" d="M310 116 420 84 474 98 520 86 601 106 695 90 733 97 800 80V116Z"/>
  </g>"##;

/// The color and the label of a status.
fn status(goal: &Goal) -> (&'static str, &'static str) {
    match goal.status.as_str() {
        "active" => ("#ffb16f", "Active"),
        "done" => ("#6ee2ba", "Done"),
        "paused" => ("#bbc0d1", "Paused"),
        _ => ("#b7abff", "Open"),
    }
}

/// The stages of a timeline in their order: whose goals are in each, its name and its color.
const STAGES: [(&str, &str, &str); 6] = [
    ("done", "Done", "#6ee2ba"), ("active", "Now", "#ffb16f"), ("next", "Next", "#b7abff"),
    ("later", "Later", "#95b8fe"), ("open", "Open", "#b7abff"), ("paused", "Paused", "#bbc0d1"),
];

fn stage(goal: &Goal) -> &str {
    if goal.status == "open" && !goal.stage.is_empty() { &goal.stage } else { &goal.status }
}

fn count(number: usize, one: &str, more: &str) -> String {
    format!("{number} {}", if number == 1 { one } else { more })
}

fn done(goals: &[&Goal]) -> usize {
    goals.iter().filter(|goal| goal.is_done()).count()
}

/// How many tasks there are, and how many of them are done.
fn tasks(goals: &[&Goal]) -> (usize, usize) {
    let mut counts = (0usize, 0usize);
    for goal in goals.iter() {
        counts.0 = counts.0.saturating_add(goal.tasks.len());
        counts.1 = counts.1.saturating_add(goal.tasks.iter().filter(|task| task.done).count());
    }
    counts
}

pub fn summary(data: &Snapshot, with_tasks: bool) -> String {
    let goals: Vec<&Goal> = data.goals.iter().collect();
    let mut text = if data.is_native() {
        format!("{} goals", goals.len())
    } else {
        format!("{} of {} goals done", done(&goals), goals.len())
    };
    if with_tasks {
        let (all, checked) = tasks(&goals);
        text.push_str("  ·  ");
        text.push_str(&count(all.saturating_sub(checked), "open task", "open tasks"));
    }
    text
}

struct Section<'a> {
    name: &'a str,
    color: &'static str,
    goals: Vec<&'a Goal>,
}

/// The goals by area, in the order that the areas first appear in.
fn areas<'a>(goals: &[&'a Goal]) -> Vec<Section<'a>> {
    let mut sections: Vec<Section<'a>> = Vec::new();
    for goal in goals.iter() {
        match sections.iter_mut().find(|section| section.name == goal.area()) {
            Some(section) => section.goals.push(*goal),
            None => sections.push(Section { name: goal.area(), color: "#c1b7ff", goals: vec![*goal] }),
        }
    }
    sections
}

fn sections<'a>(goals: Vec<&'a Goal>, options: &Options) -> Vec<Section<'a>> {
    if options.view == View::Timeline {
        let mut sections = Vec::new();
        for (key, name, color) in STAGES.iter() {
            let goals: Vec<&Goal> = goals.iter().copied().filter(|goal| stage(goal) == *key).collect();
            if !goals.is_empty() {
                sections.push(Section { name, color, goals });
            }
        }
        return sections;
    }
    if options.grouped || options.view == View::Progress {
        return areas(&goals);
    }
    vec![Section { name: "", color: "", goals }]
}

fn counter(goals: &[&Goal], is_native: bool, with_tasks: bool) -> String {
    if !is_native {
        return format!("{} / {} goals done", done(goals), goals.len());
    }
    if with_tasks { count(tasks(goals).0, "open part", "open parts") } else { count(goals.len(), "goal", "goals") }
}

fn meter(goals: &[&Goal], x: u32, y: u32, width: u32) -> String {
    let part = width as f64 * done(goals) as f64 / goals.len() as f64;
    format!(r##"<rect x="{x}" y="{y}" width="{width}" height="7" rx="3.5" fill="#41435c"/>
  <rect x="{x}" y="{y}" width="{part}" height="7" rx="3.5" fill="#6ee2ba"/>"##)
}

/// The share of goals that are done, in percent, rounded half up.
fn percent(goals: &[&Goal]) -> usize {
    let (part, all) = (done(goals).saturating_mul(200).saturating_add(goals.len()), goals.len().saturating_mul(2));
    part.checked_div(all).unwrap_or(0)
}

fn progress_row(section: &Section, all: &[&Goal], is_native: bool, with_tasks: bool) -> String {
    let name = shorten(section.name, 26);
    let next = section.goals.iter().find(|goal| !goal.is_done()).or(section.goals.first());
    let title = next.map_or(String::new(), |goal| shorten(&goal.title, 51));
    let mut counts = counter(all, is_native, with_tasks);
    let (count, checked) = tasks(all);
    if with_tasks && count > 0 && !is_native {
        counts.push_str(&format!(" · {checked}/{count} tasks done"));
    }
    let right = if is_native { String::new() } else { format!("{}%", percent(all)) };
    let last = if is_native {
        let goals = if with_tasks { counter(all, true, false) } else { String::new() };
        format!(r##"<text x="720" y="54" text-anchor="end" font-size="14" fill="#bfc0d6">{goals}</text>"##)
    } else {
        meter(all, 491, 45, 229)
    };
    format!(r##"<path stroke="#343547" d="M28 0H772"/>
    <text x="28" y="30" font-size="19" font-weight="650">{name}</text>
    <text x="28" y="55" font-size="15" fill="#bfc0d6">{title}</text>
    <text x="720" y="30" text-anchor="end" fill="#d3d3e4" font-size="14">{counts}</text>
    <text x="772" y="54" text-anchor="end" font-size="15" fill="#80e1c3">{right}</text>
    {last}"##)
}

fn heading(section: &Section, all: &[&Goal], options: &Options, is_native: bool) -> String {
    let (name, color) = (shorten(section.name, 38), section.color);
    let is_timeline = options.view == View::Timeline;
    let bar = if is_timeline || is_native { String::new() } else { meter(all, 491, 18, 155) };
    let counts = if is_timeline { count(section.goals.len(), "goal", "goals") } else { counter(all, is_native, options.tasks) };
    format!(r##"<rect x="18" y="4" width="764" height="34" rx="6" fill="#25263b"/>
        <text x="29" y="27" font-size="16" font-weight="650" fill="{color}">{name}</text>
        {bar}
        <text x="762" y="26" text-anchor="end" font-size="14" fill="#d4d4e8">{counts}</text>"##)
}

fn goal_row(goal: &Goal, options: &Options, section: &Section, is_native: bool) -> String {
    let (color, label) = status(goal);
    let (all, checked) = tasks(&[goal]);
    let counts = if !options.tasks || all == 0 {
        String::new()
    } else if is_native {
        count(all.saturating_sub(checked), "task", "tasks")
    } else {
        format!("{checked}/{all} tasks done")
    };
    let is_timeline = options.view == View::Timeline;
    let most = if counts.is_empty() { 58 } else { 48 };
    let title = if is_timeline && options.grouped {
        shorten(&format!("{} · {}", goal.area(), goal.title), most)
    } else {
        shorten(&goal.title, most)
    };
    let left = if is_timeline { 59 } else { 28 };
    let line = if is_timeline {
        format!(r##"<path stroke="{}" opacity=".55" stroke-width="2" d="M37 0V44"/>"##, section.color)
    } else {
        String::new()
    };
    let check = if goal.is_done() {
        format!(r##"<path stroke="{color}" stroke-width="2" fill="none" d="m33 22 3 3 5-6"/>"##)
    } else {
        String::new()
    };
    format!(r##"<path stroke="#313244" d="M{left} 0H772"/>
    {line}
    <circle cx="37" cy="22" r="8" fill="#151624" stroke="{color}" stroke-width="2"/>
    {check}
    <text x="59" y="28" font-size="17" font-weight="500">{title}</text>
    <text x="671" y="27" font-size="14" text-anchor="end" fill="#b8b9cd">{counts}</text>
    <rect x="696" y="9" width="76" height="26" rx="13" fill="{color}" opacity=".12"/>
    <text x="734" y="27" font-size="14" font-weight="600" text-anchor="middle" fill="{color}">{label}</text>"##)
}

/// `2026-12-14T..` as Dec 14, 2026.
fn date(time: &str) -> String {
    const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    let number = |from: usize, to: usize| time.get(from..to).and_then(|digits| digits.parse::<usize>().ok()).unwrap_or(0);
    let month = MONTHS.get(number(5, 7).saturating_sub(1)).copied().unwrap_or("");
    format!("{month} {}, {}", number(8, 10), number(0, 4))
}

fn release_rows(releases: &[Release]) -> String {
    let longest = releases.iter().fold(0, |most, release| release.tag.chars().count().max(most)).min(20);
    let x = longest * 9 + 143;
    let width = 659usize.saturating_sub(x);
    // 7.8 units for a letter.
    let letters = width.saturating_mul(10) / 78;
    let mut rows = format!(r##"<defs>
    <clipPath id="version"><rect x="129" width="{}" height="36"/></clipPath>
    <clipPath id="headline"><rect x="{x}" width="{width}" height="36"/></clipPath>
    </defs>
    <rect x="18" width="764" height="{}" rx="8" fill="#2c293c"/>
    "##, x.saturating_sub(137), releases.len().saturating_mul(36).saturating_add(2));
    let mut y = 0u32;
    for release in releases.iter() {
        let (color, label) = if release.prerelease { ("#c7bbff", "Preview") } else { ("#ffbb8c", "Released") };
        let (tag, title, date) = (shorten(&release.tag, longest), shorten(&release.title, letters), date(&release.published_at));
        rows.push_str(&format!(r##"<g transform="translate(0 {y})" font-size="15">
      <path d="M29 11h9l8 8-8 8-9-9Z" fill="none" stroke="{color}" stroke-width="1.7" stroke-linejoin="round"/>
      <circle cx="34" cy="15.5" r="1.5" fill="{color}"/>
      <text x="55" y="24" fill="{color}" font-weight="600">{label}</text>
      <text x="129" y="24" fill="{color}" font-family="ui-monospace, monospace" font-size="14" clip-path="url(#version)">{tag}</text>
      <text x="{x}" y="24" clip-path="url(#headline)">{title}</text>
      <text x="771" y="24" text-anchor="end" fill="#cdcde1" font-size="14">{date}</text>
    </g>"##));
        y = y.saturating_add(36);
    }
    rows
}

/// The rows of an image, each below the last.
struct Rows {
    svg: String,
    end: u32,
}

impl Rows {
    fn add(&mut self, content: &str, height: u32) {
        self.svg.push_str(&format!(r##"<g transform="translate(0 {})">{content}</g>"##, self.end));
        self.end = self.end.saturating_add(height);
    }
}

pub fn svg(data: &Snapshot, options: &Options) -> String {
    let is_native = data.is_native();
    let everything: Vec<&Goal> = data.goals.iter().collect();
    let visible: Vec<&Goal> = data.goals.iter().filter(|goal| !options.hide_done || !goal.is_done())
        .take(if options.top { 10 } else { 12 }).collect();
    let areas = areas(&everything);
    let mut rows = Rows { svg: String::new(), end: 122 };

    let releases = data.releases.get(..options.releases).unwrap_or(&data.releases);
    if !releases.is_empty() {
        rows.add(&release_rows(releases), (releases.len() as u32).saturating_mul(36).saturating_add(12));
    }
    for section in sections(visible.clone(), options).iter() {
        // Totals are of the whole area, with the goals that aren't shown.
        let all = areas.iter().find(|area| area.name == section.name).map_or(&section.goals, |area| &area.goals);
        if options.view == View::Progress {
            rows.add(&progress_row(section, all, is_native, options.tasks), 76);
            continue;
        }
        if !section.name.is_empty() {
            rows.add(&heading(section, all, options, is_native), 42);
        }
        for goal in section.goals.iter() {
            rows.add(&goal_row(goal, options, section, is_native), 44);
        }
    }
    if visible.is_empty() && releases.is_empty() {
        rows.add(r##"<text x="28" y="25" font-size="16">No goals to display</text>"##, 42);
    }
    if !visible.is_empty() && visible.len() < everything.len() {
        rows.add(&format!(r##"<text x="28" y="24" fill="#cdcde1" font-size="14">Showing {} of {} goals · Totals include hidden goals</text>"##,
            visible.len(), everything.len()), 38);
    }

    let title = match options.view {
        View::Progress => "PROGRESS BY AREA",
        View::Timeline => "PROJECT TIMELINE",
        View::List => "PROJECT ROADMAP",
    };
    let mut description: Vec<String> = Vec::new();
    for release in releases.iter() {
        let kind = if release.prerelease { "Preview" } else { "Released" };
        let day = release.published_at.get(..10).unwrap_or("");
        description.push(format!("{kind} {} · {} · {day}", release.tag, release.title));
    }
    for goal in visible.iter() {
        description.push(format!("{} — {}", goal.title, goal.status));
    }
    let description = escape(&description.join(". "));
    let summary = summary(data, options.tasks);
    let caption = escape(&format!("{} roadmap — {summary}", data.repo));
    let (repo, indexed, sha) = (shorten(&data.repo, 29), minute(&data.indexed_at), start(&data.sha));
    let Rows { svg: rows, end } = rows;
    let (height, footer) = (end.saturating_add(54), end.saturating_add(31));
    format!(r##"<svg xmlns="http://www.w3.org/2000/svg" width="800" height="{height}" viewBox="0 0 800 {height}" role="img" aria-labelledby="title desc">
  <title id="title">{caption}</title>
  <desc id="desc">{description}</desc>
  <rect width="800" height="{height}" rx="16" fill="#151624"/>
  {HORIZON}
  <g font-family="Inter, -apple-system, BlinkMacSystemFont, Arial, sans-serif" fill="#fafaff">
    <text x="28" y="32" font-size="12" font-weight="700" letter-spacing="2" fill="#ffb88a">{title}</text>
    <text x="27" y="67" font-size="27" font-weight="700">{repo}</text>
    <text x="28" y="96" font-size="16" fill="#cdcde1" xml:space="preserve">{summary}</text>
    {rows}
    <path stroke="#343547" d="M28 {end}H772"/>
    <g font-size="14" fill="#a9a9c5">
      <text x="28" y="{footer}">Indexed {indexed} UTC  ·  {sha}</text>
      <text x="772" y="{footer}" text-anchor="end" font-weight="600">roadmap.rattled.dev</text>
    </g>
  </g>
</svg>"##)
}

/// `2026-12-19T01:23:45.000Z` as 2026-12-19 01:23.
pub fn minute(time: &str) -> String {
    time.get(..16).unwrap_or(time).replacen('T', " ", 1)
}

/// What is shown of a commit.
pub fn start(sha: &str) -> &str {
    sha.get(..8).unwrap_or(sha)
}
