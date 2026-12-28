// Only reviewed public repositories are indexed. Never accept a source URL from an HTTP request.
export const projects = [
  {
    repo: 'disturbing/Rattled', format: 'rattle',
    // Skip intermediate compiler artifacts in the public release feed.
    releasePrefix: 'toolchain-',
    // Keep old embeds and the last good snapshot available across the rename.
    storageKey: 'disturbing/rattle', aliases: ['disturbing/rattle', 'disturbing/rattled'],
    // Display categories only. Open parts always come from the upstream BUILD.bazel.
    groups: {
      arm64_branches: 'Targets', windows: 'Targets',
      edit_cycle: 'Compiler', split_derives: 'Compiler',
      native_release: 'Distribution', utf8_contracts: 'Proofs',
    },
  },
  { repo: 'disturbing/rattle-cloudflare', format: 'markdown', preview: 'contributor-roadmap' },
];
