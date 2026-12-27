// Only reviewed public repositories are indexed. Never accept a source URL from an HTTP request.
export const projects = [
  {
    repo: 'disturbing/rattle', format: 'rattle',
    // Display categories only. Open parts always come from the upstream BUILD.bazel.
    groups: {
      arm64_branches: 'Targets', windows: 'Targets',
      edit_cycle: 'Compiler', split_derives: 'Compiler',
      native_release: 'Distribution', utf8_contracts: 'Proofs',
    },
  },
  { repo: 'disturbing/rattle-cloudflare', format: 'markdown', preview: 'contributor-roadmap' },
];
