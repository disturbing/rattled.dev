//! Reads a project's public files and releases from GitHub.

use crate::goals::{self, wrong};
use crate::projects::{Format, Project};
use crate::snapshot::{Release, Snapshot};
use crate::text::{is_space, lines, trim, unlink};
use std::time::UNIX_EPOCH;
use worker::{Error, JsonRef, Request, fetch_streamed};

/// `None` only if there is no such file and it is `optional`.
fn get(url: &str, accept: &str, optional: bool) -> Result<Option<String>, Error> {
    let mut request = Request::get(url);
    request.headers = vec![
        (String::from("User-Agent"), String::from("rattled-roadmap")),
        (String::from("accept"), String::from(accept)),
    ];
    let response = fetch_streamed(&request)?;
    if response.status < 200 || response.status > 299 {
        response.body.cancel()?;
        if optional && response.status == 404 {
            return Ok(None);
        }
        return Err(Error(format!("GitHub HTTP {} for {url}", response.status)));
    }
    let mut bytes: Vec<u8> = Vec::new();
    while let Some(part) = response.body.next()? {
        bytes.extend_from_slice(&part);
        if bytes.len() > 131072 {
            response.body.cancel()?;
            return Err(wrong("Source exceeds 128 KiB", ""));
        }
    }
    let Ok(text) = String::from_utf8(bytes) else {
        return Err(wrong("Source isn't UTF-8", ""));
    };
    Ok(Some(match text.strip_prefix('\u{feff}') {
        Some(rest) => String::from(rest),
        None => text,
    }))
}

fn required(url: &str, accept: &str) -> Result<String, Error> {
    Ok(get(url, accept, false)?.unwrap_or(String::new()))
}

/// The commit that a branch is at.
fn resolve(repo: &str, branch: &str) -> Result<String, Error> {
    let url = format!("https://api.github.com/repos/{repo}/commits/{}", encoded(branch));
    let sha = required(&url, "application/vnd.github.sha")?;
    if sha.len() == 40 && sha.bytes().all(is_hex) { Ok(sha) } else { Err(wrong("Invalid commit", "")) }
}

fn is_hex(byte: u8) -> bool {
    matches!(byte, b'0'..=b'9' | b'a'..=b'f')
}

/// For a part of a URL's path, as `encodeURIComponent` does.
fn encoded(text: &str) -> String {
    let mut out = String::new();
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

pub fn snapshot(project: &Project) -> Result<Snapshot, Error> {
    let repo = project.repo;
    let raw = format!("https://raw.githubusercontent.com/{repo}");
    let mut branch = "HEAD";
    let mut sha = resolve(repo, branch)?;
    let mut source_index = false;
    let goals = match project.format {
        Format::Markdown => {
            let mut body = get(&format!("{raw}/{sha}/GOALS.md"), "*/*", project.preview.is_some())?;
            if let (None, Some(preview)) = (&body, project.preview) {
                branch = preview;
                sha = resolve(repo, branch)?;
                body = get(&format!("{raw}/{sha}/GOALS.md"), "*/*", false)?;
            }
            goals::markdown(&body.unwrap_or(String::new()))?
        }
        Format::Rattle => {
            // Only a missing index denotes a pre-migration revision. Keep the last snapshot on other errors.
            let mut goals = if let Some(index) = get(&format!("{raw}/{sha}/roadmap.json"), "*/*", true)? {
                source_index = true;
                goals::source(&index)?
            } else {
                let listing = required(&format!("https://api.github.com/repos/{repo}/contents/rattle/goals?ref={sha}"), "*/*")?;
                let mut old = Vec::new();
                for id in crates(&listing)?.iter() {
                    let build = required(&format!("{raw}/{sha}/rattle/goals/{id}/BUILD.bazel"), "*/*")?;
                    old.push(goals::rattle(id, &build)?);
                }
                old
            };
            for goal in goals.iter_mut() {
                if let Some((_, group)) = project.groups.iter().find(|(name, _)| *name == goal.id.as_str()) {
                    goal.set_group(group);
                }
            }
            goals
        }
    };
    let Ok(now) = UNIX_EPOCH.try_elapsed() else {
        return Err(wrong("The clock doesn't work", ""));
    };
    let now = now.as_secs().saturating_mul(1000).saturating_add(now.subsec_millis() as u64);
    Ok(Snapshot {
        repo: String::from(repo), format: project.format, sha, branch: String::from(branch), indexed_at: iso_time(now),
        goals, source_index, releases: Vec::new(),
    })
}

/// The folders in a listing, by name.
fn crates(listing: &str) -> Result<Vec<String>, Error> {
    let JsonRef::List(entries) = JsonRef::parse(listing)? else {
        return Err(wrong("Unsupported goals directory", ""));
    };
    let mut names: Vec<String> = Vec::new();
    for entry in entries.iter() {
        if *entry == JsonRef::Null {
            return Err(wrong("Unsupported goals directory", ""));
        }
        if entry.get("type").and_then(|kind| kind.as_text()) == Some("dir") {
            names.push(String::from(entry.get("name").and_then(|name| name.as_text()).unwrap_or("")));
        }
    }
    if names.len() > 30 || !names.iter().all(|name| goals::is_identifier(name)) {
        return Err(wrong("Unsupported goals directory", ""));
    }
    names.sort();
    Ok(names)
}

/// Milliseconds since 1970 as 2026-12-19T01:23:45.000Z.
fn iso_time(now: u64) -> String {
    let seconds = now / 1000;
    // Counts days from March 1 of the year 0, so that a leap day is the last of its year. 400 years have 146,097 days.
    let days = seconds / 86400 + 719468;
    let of_era = days % 146097;
    let year_of_era = (of_era - of_era / 1460 + of_era / 36524 - of_era / 146096) / 365;
    let of_year = of_era.saturating_sub(365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let from_march = (5 * of_year + 2) / 153;
    let day = of_year.saturating_sub((153 * from_march + 2) / 5) + 1;
    let month = if from_march < 10 { from_march + 3 } else { from_march - 9 };
    let year = days / 146097 * 400 + year_of_era + if month < 3 { 1 } else { 0 };
    let (hour, minute, second) = (seconds / 3600 % 24, seconds / 60 % 60, seconds % 60);
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{:03}Z", now % 1000)
}

/// Up to three releases, the newest first. Previews only count if there is nothing else.
pub fn recent_releases(project: &Project) -> Result<Vec<Release>, Error> {
    let url = format!("https://api.github.com/repos/{}/releases?per_page=5", project.repo);
    let feed = required(&url, "application/vnd.github+json")?;
    let JsonRef::List(entries) = JsonRef::parse(&feed)? else {
        return Err(wrong("Expected a list of releases", ""));
    };
    let mut releases: Vec<Release> = entries.iter().filter_map(|entry| release(entry, project.release_prefix)).collect();
    if releases.iter().any(|release| !release.prerelease) {
        releases.retain(|release| !release.prerelease);
    }
    // These times are all written alike, so their order is that of their text.
    releases.sort_by(|a, b| b.published_at.cmp(&a.published_at));
    releases.truncate(3);
    Ok(releases)
}

fn release(entry: &JsonRef<'_>, prefix: &str) -> Option<Release> {
    let text = |name: &str| entry.get(name).and_then(|value| value.as_text());
    let tag = text("tag_name")?;
    let published_at = published(text("published_at")?)?;
    if is_set(entry.get("draft")) || trim(tag).is_empty() || !tag.starts_with(prefix) {
        return None;
    }
    let mut title = headline(tag, text("name").unwrap_or(""));
    if title.is_empty() {
        title = first_words(text("body").unwrap_or(""));
    }
    // One space for each run of white space.
    let words: Vec<&str> = title.split(is_space).filter(|word| !word.is_empty()).collect();
    let title: String = words.join(" ").chars().take(200).collect();
    Some(Release { tag: String::from(tag), title, published_at, prerelease: is_set(entry.get("prerelease")) })
}

/// Whether JavaScript takes a value for true.
fn is_set(value: Option<&JsonRef<'_>>) -> bool {
    match value {
        None | Some(JsonRef::Null) | Some(JsonRef::Bool(false)) => false,
        Some(JsonRef::Number(number)) => number.parse::<f64>().is_ok_and(|number| number != 0.0),
        Some(JsonRef::Text(text)) => !text.is_empty(),
        _ => true,
    }
}

/// GitHub's 2026-12-19T01:23:45Z, with the milliseconds that a snapshot has.
fn published(time: &str) -> Option<String> {
    let (seconds, fraction) = match time.strip_suffix('Z')?.split_once('.') {
        Some((seconds, fraction)) if !fraction.is_empty() => (seconds, fraction),
        Some(_) => return None,
        None => (time.strip_suffix('Z')?, "0"),
    };
    let shape: String = seconds.chars().map(|c| if c.is_ascii_digit() { '0' } else { c }).collect();
    if shape != "0000-00-00T00:00:00" || !fraction.bytes().all(|digit| digit.is_ascii_digit()) {
        return None;
    }
    let part = |from: usize, to: usize| seconds.get(from..to).unwrap_or("");
    let is_valid = ("01"..="12").contains(&part(5, 7)) && ("01"..="31").contains(&part(8, 10))
        && part(11, 13) < "24" && part(14, 16) < "60" && part(17, 19) < "60";
    if is_valid { Some(format!("{seconds}.{:0<3.3}Z", fraction)) } else { None }
}

/// A release's name, without the tag that it may start with and the revision that the tag may end with.
fn headline(tag: &str, name: &str) -> String {
    let is_gap = |c: char| matches!(c, ' ' | '·' | ':' | '–' | '—' | '-');
    let mut title = trim(name);
    if let Some(rest) = title.strip_prefix(tag) {
        if rest.is_empty() || rest.starts_with(is_gap) {
            title = rest.trim_start_matches(is_gap);
        }
    }
    let revision = tag.rsplit_once('-').map_or("", |(_, revision)| revision);
    if revision.len() < 7 || revision.len() > 40 || !revision.bytes().all(is_hex) {
        return String::from(title);
    }
    title.replacen(&format!(" ({revision})"), "", 1)
}

/// The first line of release notes that is no heading, without its Markdown.
fn first_words(notes: &str) -> String {
    let mut units = 0usize;
    let mut start = String::new();
    for c in notes.chars() {
        units = units.saturating_add(c.len_utf16());
        if units > 512 {
            // Half of a character has always counted as one that can't be shown.
            if units == 513 && c.len_utf16() == 2 {
                start.push('\u{fffd}');
            }
            break;
        }
        start.push(c);
    }
    let all = lines(&start);
    let line = all.iter().find(|line| !trim(line).is_empty() && !trim(line).starts_with('#')).map_or("", |line| *line);
    let line = line.strip_prefix("- ").or(line.strip_prefix("* ")).unwrap_or(line);
    unlink(line, false).replace(['*', '`'], "")
}
