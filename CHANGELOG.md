# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Renamed the package and bundle to `dsh-sync-alan` (repository
  `L-Y-Zhing-01/dsh-sync-alan`). The manifest path, credential key prefix, HTTP
  bridge path and header, state directory, and settings section id keep the
  original `dsh-plugin-sync` namespace so existing manifests, credentials, saved
  settings, and clients keep working. Remove the old bundle before installing
  this one.
- Shared identifiers (plugin id, HTTP bridge path and request header, credential
  key prefix, state directory) live in `src/constants.js`; the manifest and
  credential defaults derive from them.
- The documentation checker matches machine-specific paths and accounts with
  generic patterns instead of embedding the values it guards against.
- A generic error keeps a localized body; the Host's technical message moves to
  the details block.

### Fixed

- A missing `DSH_PROFILE` is resolved from `DSH_PROFILE_DIR` before falling back
  to the `desktop` profile name.

## [1.0.0] - 2026-11-30

### Added

- Nutstore WebDAV synchronization of non-official DSH plugin inventories.
- Automatic install of missing portable npm/GitHub plugins.
- Cloud `enabled` as the authoritative enablement source, with local-only
  plugins disabled but retained.
- First-sync safety: an empty or never-fetched cloud manifest never disables
  local plugins.
- Settings → Plugin sync section with connection test, credential storage,
  upload confirmation, cloud/local tables, status badges, and observable jobs.
- Two-stage official classification using `@deepseek-ai/dsh-official-bundles`;
  scope matches without a list hit remain in manual review.
- Explicit per-plugin cloud state upload for already-recorded plugins.
- Semver-aware version handling: local-newer versions repair the cloud row,
  local-lower versions offer an explicit upgrade to the newest published
  compatible version (not the cloud version).
- Nutstore `AncestorsNotFound` handling: missing collections are created and
  `MKCOL` is retried without a trailing slash when necessary.
- English and Chinese UI, plugin metadata, and documentation.
- Configuration, architecture, troubleshooting, development, releasing,
  security, contribution, and code-of-conduct documentation.
- GitHub issue templates, pull-request template, CI workflow, and repository
  metadata.
- Test suite covering model, inventory, storage, sync policy, version repair,
  upgrade, and credential-safe behavior.

### Security

- Application password stored in the DSH credential store, never returned to
  the Client or written to the manifest/state/logs.
- Same-origin settings bridge with JSON and custom-header checks for mutations.
- Manifest paths confined to the configured WebDAV base.
