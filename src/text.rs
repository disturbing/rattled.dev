//! Text as the site has always treated it: white space and lengths are JavaScript's, which differ a little from Rust's.

/// What `trim` and `\s` take for white space in JavaScript.
pub fn is_space(c: char) -> bool {
    matches!(c, '\t'..='\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}'
        | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}

/// What `.` doesn't match in a JavaScript pattern.
pub fn ends_line(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

pub fn trim(text: &str) -> &str {
    text.trim_matches(is_space)
}

/// The text before the first end of a line of any kind.
pub fn first_line(text: &str) -> &str {
    text.split(ends_line).next().unwrap_or("")
}

/// Splits at \n and \r\n. A last line without a \n keeps its \r.
pub fn lines(text: &str) -> Vec<&str> {
    let mut lines: Vec<&str> = Vec::new();
    let mut rest = text;
    while let Some((line, after)) = rest.split_once('\n') {
        lines.push(line.strip_suffix('\r').unwrap_or(line));
        rest = after;
    }
    lines.push(rest);
    lines
}

/// For text and quoted attributes in HTML and SVG. XML can't hold the characters that become spaces.
pub fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '\0'..='\u{1f}' | '\u{fffe}' | '\u{ffff}' => out.push(' '),
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
    }
    out
}

/// Escaped, and at most this many characters long before that.
pub fn shorten(text: &str, most: usize) -> String {
    if text.chars().nth(most).is_none() {
        return escape(text);
    }
    let mut short: String = text.chars().take(most.saturating_sub(1)).collect();
    short.push('…');
    escape(&short)
}

/// Puts the label in place of each Markdown link. With `flat`, brackets in a label and parentheses in a target make it no link.
pub fn unlink(text: &str, flat: bool) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, after)) = rest.split_once('[') {
        out.push_str(before);
        if let Some((label, tail)) = link(after, flat) {
            out.push_str(label);
            rest = tail;
        } else {
            out.push('[');
            rest = after;
        }
    }
    out.push_str(rest);
    out
}

/// The label of the link whose first bracket is just before this, and what comes after the link.
fn link(text: &str, flat: bool) -> Option<(&str, &str)> {
    let (label, after) = until(text, ']', if flat { '[' } else { ']' })?;
    let (_, tail) = until(after.strip_prefix('(')?, ')', if flat { '(' } else { ')' })?;
    Some((label, tail))
}

/// Something, up to `end`, and what comes after. It ends the search at `other` too, so many brackets don't take long.
fn until(text: &str, end: char, other: char) -> Option<(&str, &str)> {
    let at = text.find(|c: char| c == end || c == other)?;
    let (found, rest) = (text.get(..at)?, text.get(at..)?);
    if found.is_empty() { None } else { Some((found, rest.strip_prefix(end)?)) }
}
