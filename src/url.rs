//! The parts of a request's URL, as JavaScript's `URL` gives them. The Worker gets the URL as the client sent it.

pub struct Url<'a> {
    pub origin: String,
    pub path: String,
    query: &'a str,
}

impl<'a> Url<'a> {
    pub fn parse(url: &'a str) -> Url<'a> {
        let url = url.split('#').next().unwrap_or("");
        let (url, query) = url.split_once('?').unwrap_or((url, ""));
        let (scheme, rest) = url.split_once("://").unwrap_or(("https", url));
        let host = rest.split(['/', '\\']).next().unwrap_or("");
        let path = rest.strip_prefix(host).unwrap_or("");
        Url { origin: origin(scheme, host), path: tidy(path), query }
    }

    /// The first value under this name in the query.
    pub fn get(&self, name: &str) -> Option<Vec<u8>> {
        for pair in self.query.split('&') {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            if decoded(key) == name.as_bytes() {
                return Some(decoded(value));
            }
        }
        None
    }

    pub fn has(&self, name: &str, value: &str) -> bool {
        self.get(name).is_some_and(|found| found == value.as_bytes())
    }
}

fn origin(scheme: &str, host: &str) -> String {
    let host = host.to_ascii_lowercase();
    if let Some((name, port)) = host.rsplit_once(':') {
        if port.bytes().all(|digit| digit.is_ascii_digit()) {
            let port = port.trim_start_matches('0');
            let usual = if scheme == "http" { "80" } else { "443" };
            return if port.is_empty() || port == usual { format!("{scheme}://{name}") } else { format!("{scheme}://{name}:{port}") };
        }
    }
    format!("{scheme}://{host}")
}

/// Takes the steps in a path that `.` and `..` ask for.
fn tidy(path: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    let mut ends_open = true;
    for part in path.split(['/', '\\']).skip(1) {
        let dots = part.to_ascii_lowercase().replace("%2e", ".");
        ends_open = matches!(dots.as_str(), "." | "..");
        if dots == ".." {
            parts.pop();
        } else if !ends_open {
            parts.push(part);
        }
    }
    let mut tidied = String::new();
    for part in parts.iter() {
        tidied.push('/');
        tidied.push_str(part);
    }
    if ends_open {
        tidied.push('/');
    }
    tidied
}

fn decoded(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len());
    let mut rest = text.as_bytes();
    while let Some((byte, after)) = rest.split_first() {
        rest = after;
        match (*byte, after) {
            (b'+', _) => out.push(b' '),
            (b'%', [high, low, tail @ ..]) => match (digit(*high), digit(*low)) {
                (Some(high), Some(low)) => {
                    out.push(high << 4 | low);
                    rest = tail;
                }
                _ => out.push(b'%'),
            },
            (byte, _) => out.push(byte),
        }
    }
    out
}

fn digit(byte: u8) -> Option<u8> {
    (byte as char).to_digit(16).map(|digit| digit as u8)
}
