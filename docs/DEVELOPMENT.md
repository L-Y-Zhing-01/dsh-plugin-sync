# Development

## Prerequisites

- Node.js 18.17+ (the tests use the built-in `node:test` runner and the Fetch API).
- A DeepSeek Harness installation for manual integration testing.
- No build step: the Host is plain ESM and `client.js` is a hand-written ModuleLoader bundle.

## Install the checkout into a profile

```text
plugin_manager install_bundle target="<absolute-path-to-dsh-plugin-sync>"
```

The manager links this directory into the active profile. Restart the profile after changing Host code; the Client module is served by DSH's client-module system.

## Run the tests

```bash
npm test
```

Equivalent:

```bash
node --test tests/*.test.mjs
```

The suite is self-contained. `tests/storage.test.mjs` starts a local `node:http` WebDAV mock; `tests/sync.test.mjs` uses a temporary profile directory and a fake plugin manager. No Nutstore account is needed for tests.

Useful additional checks:

```bash
node --check index.js
node --check client.js
node --check src/*.js
```

## Code layout

| File | Responsibility |
|---|---|
| `index.js` | Host export, dependency injection, runtime lifetime |
| `client.js` | Settings section, dictionaries, styles, polling |
| `src/config.js` | Schemastery schema and live-value reader |
| `src/constants.js` | Shared ids: bridge path/header, credential prefix, state directory |
| `src/model.js` | Manifest model, normalization, diff/merge, semver, cloud version repair |
| `src/official.js` | Official-list loading and fail-closed classification |
| `src/inventory.js` | Profile `package.json` and `node_modules` inspection |
| `src/storage.js` | StorageAdapter contract and Nutstore WebDAV implementation |
| `src/sync.js` | Pull/push/remove/version/upgrade policy |
| `src/runtime.js` | Credentials, state, auto-pull, HTTP bridge, jobs |
| `src/state.js` | Non-secret persisted view |
| `src/util.js` | Error codes, paths, redaction, timestamps |

## Invariants

Keep these true when changing the plugin:

1. **Never edit `node_modules` or the profile's patch directly.** Installation and enablement go through `pluginManager`; configuration goes through `configEditor`.
2. **The cloud `enabled` value is authoritative on pull.** Never overwrite it from the local inventory during a pull.
3. **Upload reads local `enabled` at upload time.** Do not use a stale snapshot.
4. **Disabled is not uninstalled.** Removal from cloud and local uninstall are separate operations.
5. **Never trust the `@deepseek-ai/` scope alone.** Use `@deepseek-ai/dsh-official-bundles`; fail closed to needs-review.
6. **Never put the application password in config, state, logs, errors, or Client state.**
7. **First sync with an empty or never-fetched cloud must not mutate local state.**
8. **A manifest is written only after a successful read/merge.** Do not overwrite a malformed manifest.
9. **One job at a time.** Report progress through the job steps and persist only the final summary.

## Adding another storage backend

Implement the contract in `src/storage.js`:

```js
class StorageAdapter {
  async testConnection() {}
  async getManifestText() {}
  async putManifestText(text) {}
  async exists() {}
}
```

Then extend the factory used by `SyncEngine` (or make the adapter selectable through config). Keep:

- bounded request timeouts;
- auth errors mapped to `SyncError('auth-failed', ...)`;
- missing files returning `null` from `getManifestText()`;
- atomic-enough write semantics for the backend;
- no credentials in diagnostics.

Add a mock-server test before wiring it into the UI.

## Testing the sync policy

`SyncEngine` accepts its dependencies explicitly. A test can use:

- a temporary profile with `package.json` and `node_modules/<name>/package.json`;
- a fake `pluginManager` implementing `listBundles`, `installBundle`, `setBundleEnabled`, `listVersions`, and `updateBundle`;
- a local WebDAV mock passed through `createAdapter`;
- an in-memory state object and a no-op `saveState`.

Cover first-run safety, cloud-only install, local-only disable, version repair, upgrade, and failure paths.

## Client UI conventions

- Use React from `require('react')`; do not add a second React or import DSH Client packages.
- Render styles as a component-local `<style>` with `--dsw-alias-*` theme tokens; no literal colors except `transparent`.
- Keep factories free of side effects. Register locale and slots inside `apply`.
- Route visible text through `ctx.locale`; add both `en` and `zh` entries.
- All automatic flows are non-blocking. Use inline panels, badges, and details instead of modals.
- Keep confirmations explicit: upload count, cloud removal, clear password.
- Use `role="switch"` and `aria-checked` for toggles, labels for inputs, focus styles, and `aria-live` for job status.

## Manual integration checklist

1. Install the bundle and restart the profile.
2. Open **Settings → Plugin sync**; verify the nav entry and localized labels.
3. Test connection with a Nutstore account; verify directory creation.
4. With an empty cloud, confirm that nothing is disabled before upload.
5. Upload a subset; inspect `dsh-plugin-sync.json` in Nutstore.
6. On a second profile/machine, pull and verify install, enabled, and version-mismatch states.
7. Toggle a recorded plugin locally, upload its state, and verify the cloud `enabled`.
8. Set a lower local version and verify **Upgrade to latest** uses the newest published version, not the cloud version.
9. Revoke the application password and verify the auth error and password-update path.
10. Restart the profile and confirm persisted last-sync state.

## Release

See [RELEASING.md](RELEASING.md).

## Pull request expectations

- Keep the change focused.
- Add or update tests for behavior changes.
- Run `npm test` and `node --check` for changed files.
- Update README/docs for user-visible behavior.
- Do not commit local profiles, credentials, state files, or logs.
