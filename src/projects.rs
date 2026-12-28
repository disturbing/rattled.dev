//! Only reviewed public repositories are indexed. Never accept a source URL from an HTTP request.

#[derive(Clone, Copy, PartialEq)]
pub enum Format {
    Markdown,
    Rattle,
}

pub struct Project {
    pub repo: &'static str,
    pub format: Format,
    /// A branch to read while the default branch has no GOALS.md yet.
    pub preview: Option<&'static str>,
    /// Only releases whose tag starts so are shown.
    pub release_prefix: &'static str,
    /// The key in KV, if it isn't the repository.
    pub storage_key: Option<&'static str>,
    /// Other paths that show this project.
    pub aliases: &'static [&'static str],
    /// Areas of native goal crates.
    pub groups: &'static [(&'static str, &'static str)],
}

/// What a project has unless its entry says otherwise.
const PROJECT: Project = Project {
    repo: "", format: Format::Markdown, preview: None, release_prefix: "", storage_key: None, aliases: &[], groups: &[],
};

pub static PROJECTS: &[Project] = &[
    Project {
        repo: "disturbing/Rattled", format: Format::Rattle,
        // Skip intermediate compiler artifacts in the public release feed.
        release_prefix: "toolchain-",
        // Keep old embeds and the last good snapshot available across the rename.
        storage_key: Some("disturbing/rattle"), aliases: &["disturbing/rattle", "disturbing/rattled"],
        // Display categories only. Open parts always come from the upstream BUILD.bazel.
        groups: &[
            ("arm64_branches", "Targets"), ("windows", "Targets"),
            ("edit_cycle", "Compiler"), ("split_derives", "Compiler"),
            ("native_release", "Distribution"), ("utf8_contracts", "Proofs"),
        ],
        ..PROJECT
    },
    Project { repo: "disturbing/rattle-cloudflare", preview: Some("contributor-roadmap"), ..PROJECT },
];
