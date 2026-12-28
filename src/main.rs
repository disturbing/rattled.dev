//! Serves cached roadmaps of public GitHub projects, and refreshes them on a schedule.

use std::io::{Write, stderr, stdout};
use worker::{Answer, Binding, Error, Json, Kv, Request, Response, Scheduled, Stream, Worker};

mod github;
mod goals;
mod page;
mod projects;
mod render;
mod snapshot;
mod text;
mod url;

use projects::{PROJECTS, Project};
use render::Options;
use snapshot::{Snapshot, Stored};
use url::Url;

fn main() {
    // Streamed, as nothing reads a request's body.
    Worker::new().fetch_streamed(serve).scheduled(refresh_all).run();
}

fn key(project: &Project) -> &'static str {
    project.storage_key.unwrap_or(project.repo)
}

fn refresh(project: &Project) -> Result<Snapshot, Error> {
    let mut data = github::snapshot(project)?;
    match github::recent_releases(project) {
        Ok(releases) => data.releases = releases,
        // Release metadata is optional. Never delay a good goals update on a failed feed.
        Err(error) => complain(&about(project, "releases", &error.0)),
    }
    let image = render::svg(&data, &Options::USUAL);
    Kv::new("SNAPSHOTS").put(key(project), Stored::write(&data, &image).as_bytes())?;
    Ok(data)
}

/// Unlike `println!` and `eprintln!`, these two go on if the host doesn't take the line.
fn log(line: &str) {
    let _ = stdout().write_all(format!("{line}\n").as_bytes());
}

fn complain(line: &str) {
    let _ = stderr().write_all(format!("{line}\n").as_bytes());
}

fn about(project: &Project, name: &str, value: &str) -> String {
    Json::object(vec![("repo", Json::text(project.repo)), (name, Json::text(value))]).write()
}

fn refresh_all(_: Scheduled) -> Result<(), Error> {
    let mut failures: Vec<&str> = Vec::new();
    for project in PROJECTS.iter() {
        match refresh(project) {
            Ok(data) => {
                let (sha, goals) = (Json::text(&data.sha), Json::int(data.goals.len() as i64));
                log(&Json::object(vec![("repo", Json::text(&data.repo)), ("sha", sha), ("goals", goals)]).write());
            }
            Err(error) => {
                complain(&about(project, "error", &error.0));
                failures.push(project.repo);
            }
        }
    }
    if failures.is_empty() { Ok(()) } else { Err(Error(format!("Index failed for {}", failures.join(", ")))) }
}

fn serve(request: Request, _: Stream) -> Response {
    let mut response = match route(&request) {
        Ok(response) => response,
        Err(error) => {
            complain(&error.0);
            answer(500, "text/plain", "Internal Server Error")
        }
    };
    if request.method == "HEAD" {
        response.body = Vec::new();
    }
    response
}

fn answer(status: u16, mime: &str, body: &str) -> Response {
    let mut response = Response::new(status, "", body.as_bytes().to_vec());
    let mut headers = vec![
        ("Content-Type", format!("{mime}; charset=utf-8")),
        ("Cache-Control", String::from(if status == 200 { "public, max-age=300" } else { "no-store" })),
        ("Content-Security-Policy", String::from("default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'")),
        ("X-Content-Type-Options", String::from("nosniff")),
    ];
    if status == 405 {
        headers.push(("Allow", String::from("GET, HEAD")));
    }
    if mime == "application/json" {
        headers.push(("Access-Control-Allow-Origin", String::from("*")));
    }
    response.headers = headers.into_iter().map(|(name, value)| (String::from(name), value)).collect();
    response
}

fn route(request: &Request) -> Result<Response, Error> {
    if request.method != "GET" && request.method != "HEAD" {
        return Ok(answer(405, "text/plain", "Read only"));
    }
    let url = Url::parse(&request.url);
    match url.path.as_str() {
        "/copy.js" => return Ok(answer(200, "text/javascript", page::SCRIPT)),
        "/style.css" => return Ok(answer(200, "text/css", page::STYLE)),
        _ => {}
    }
    let path = url.path.strip_prefix('/').unwrap_or("");
    let (name, kind) = if let Some(name) = path.strip_suffix(".svg") {
        (name, "svg")
    } else if let Some(name) = path.strip_suffix(".json") {
        (name, "json")
    } else {
        (path, "")
    };
    let found = PROJECTS.iter().find(|project| project.repo == name || project.aliases.contains(&name));
    let Some(project) = (if path.is_empty() { PROJECTS.first() } else { found }) else {
        return Ok(answer(404, "text/plain", "Unknown roadmap"));
    };
    let Some(value) = cached(key(project))? else {
        return Ok(answer(503, "text/plain", "Awaiting first successful index"));
    };
    let value = String::from_utf8_lossy(&value);
    let stored = Stored::split(&value).ok_or_else(|| Error(format!("KV has no snapshot of {}", project.repo)))?;
    // A snapshot indexed before a rename still describes the same commit.
    let renamed = stored.renamed(project.repo);
    let data = renamed.as_deref().unwrap_or(stored.data);
    if kind == "json" {
        return Ok(answer(200, "application/json", data));
    }
    let options = Options::read(&url);
    if kind == "svg" {
        let image = if options == Options::USUAL && renamed.is_none() {
            stored.image()?
        } else {
            render::svg(&Snapshot::read(data)?, &options)
        };
        return Ok(answer(200, "image/svg+xml", &image));
    }
    Ok(answer(200, "text/html", &page::page(&Snapshot::read(data)?, &url.origin, &options)))
}

/// Reads KV as `Kv::get` does, but keeps what it read for five minutes.
fn cached(key: &str) -> Result<Option<Vec<u8>>, Error> {
    let options = Json::object(vec![("type", Json::text("arrayBuffer")), ("cacheTtl", Json::int(300))]);
    match Binding::new("SNAPSHOTS").call("get", vec![Json::text(key), options]).send()? {
        Answer::Bytes(value) => Ok(Some(value)),
        _ => Ok(None),
    }
}
