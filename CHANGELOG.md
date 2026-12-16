# Changelog

All notable changes to this package are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/), and versions follow
[Semantic Versioning](https://semver.org/).

## [0.1.0-alpha.2] — 2026-12-16

### Fixed

- The first OIDC publish: the trusted publisher is bound to this repository's
  `release.yml`, so a `v*` tag publishes with attestations.

## [0.1.0-alpha.1] — 2026-12-16

### Added

- The first standalone release: the sandbox backend, split out of the
  `astra-harness` tree with its capability matrix, the Linux and macOS profile
  generators, the Windows helper, and the cordis plugin entry.

  The package declares the upstream window it was verified against
  (`upstream.compat >=0.2.2-rc.3 <=0.2.2-rc.5`).
