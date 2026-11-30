# Contributing

Thanks for improving `dsh-plugin-sync`.

## Before you start

- Search existing issues and pull requests.
- For a behavior change, open an issue describing the scenario first.
- For security issues, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.
- Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Ways to contribute

- Report a reproducible bug with version, OS, action, error code, and redacted logs.
- Improve documentation or troubleshooting.
- Add tests for a missing edge case.
- Implement a focused feature that fits the plugin’s scope: non-official plugin inventory, WebDAV sync, enablement, versions, or the settings UI.
- Add a storage backend behind `StorageAdapter`.

## Development setup

```bash
git clone https://github.com/L-Y-Zhing-01/dsh-plugin-sync.git
cd dsh-plugin-sync
npm test
```

Install the checkout into a throwaway DSH profile for manual testing. Do not test destructive paths against your main profile or a production Nutstore account.

## Coding guidelines

- Plain ESM JavaScript; no build step and no new runtime dependency unless necessary.
- Keep Host/Client boundaries: no Node imports in `client.js`, no DOM in the Host modules.
- Use `pluginManager` for install/enable operations and `configEditor` for config writes.
- Never log or return the application password.
- Keep cloud writes explicit and attributable to a job.
- Preserve the first-sync safety rule and the cloud `enabled` authority.
- Add both English and Chinese UI strings when adding visible text.
- Use `--dsw-alias-*` theme tokens for UI colors.
- Prefer inline confirmation over dialogs for automatic or multi-step flows.

## Tests

Add tests for behavior changes:

```bash
npm test
node --check index.js
node --check client.js
node --check src/*.js
```

A bug fix should include a regression test. WebDAV behavior can be tested against the local mock in `tests/storage.test.mjs`; policy can be tested with `SyncEngine` and a fake plugin manager.

## Commit messages

Use a concise imperative subject, optionally with a conventional prefix:

```text
fix: treat Nutstore AncestorsNotFound as a missing manifest
feat: add one-click upgrade for lower local versions
docs: add open-source contribution guide
```

Keep one logical change per pull request.

## Pull request checklist

- [ ] The change is focused and documented.
- [ ] `npm test` passes.
- [ ] Syntax checks pass for changed files.
- [ ] A regression test covers bug fixes or policy changes.
- [ ] No secrets, credentials, local profiles, state files, or machine-specific paths are included.
- [ ] UI text exists in both `en` and `zh`.
- [ ] README/docs are updated for user-visible behavior.
- [ ] If a storage or config contract changed, the manifest schema version was considered.

## Review

Maintainers may ask for tests, a narrower scope, or a design adjustment. By contributing, you agree that your contribution is licensed under the repository’s MIT license and that you will follow the [Code of Conduct](CODE_OF_CONDUCT.md).
