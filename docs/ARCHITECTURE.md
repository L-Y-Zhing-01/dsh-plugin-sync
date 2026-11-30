# Architecture

## Design goals

`dsh-plugin-sync` is a DSH bundle, not a standalone service. It should:

- use the profile's own plugin manager instead of editing `node_modules`;
- use DSH's credential store for the Nutstore application password;
- leave official DSH packages alone;
- never turn “disabled” into “uninstalled”;
- make every cloud operation observable and retryable;
- keep the first sync non-destructive on a machine with local plugins.

## Package shape

```text
dsh-plugin-sync/
├─ index.js                 Host entry: apply / inject / Config
├─ client.js                Settings → Plugin sync browser module
├─ cordis.patch.yml         Inserts one Host row
├─ src/
│  ├─ config.js             Schemastery Config schema (volatile fields)
│  ├─ constants.js          Shared ids: bridge path/header, key prefix, state dir
│  ├─ model.js              Manifest model, normalization, diff, merge, versions
│  ├─ official.js           Two-stage official classification
│  ├─ inventory.js          Profile package.json + node_modules inventory
│  ├─ storage.js            StorageAdapter + NutstoreWebDAVAdapter
│  ├─ sync.js               Pull, align, upload, remove, upgrade policy
│  ├─ runtime.js            Credentials, persisted state, auto-pull, HTTP bridge
│  ├─ state.js              Non-secret state persistence
│  └─ util.js               Errors, paths, redaction, timing
├─ locale/{en,zh}.json      Plugin Manager display metadata
├─ icon.svg
├─ docs/
└─ tests/
```

The package declares:

```json
"dsh": {
  "bundle": { "patch": "./cordis.patch.yml" },
  "client": { "platform": "web", "immediately": true }
}
```

`package.json` is the bundle manifest. `cordis.patch.yml` inserts the Host row `plugin-sync`; the same package contributes the Client module through `./client`.

## Host half

`index.js` exports `Config`, `inject = ['pluginManager']`, and `apply(ctx, config)`.

`PluginSyncRuntime` owns:

- the `SyncEngine`;
- the persisted `state` object;
- the DSH account watcher;
- credential read/write;
- config-editor writes;
- the HTTP bridge registration;
- the current job and its progress steps.

`pluginManager` is a hard dependency. `webServer`, `credentials`, `configEditor`, and `deepseekAccount` are optional and looked up with `ctx.get()`; a headless profile can still sync, while a Web profile gets the settings UI bridge.

### Lifecycle

1. `apply` creates one runtime.
2. `runtime.start()` loads the official bundle lists, reads persisted state, and reads the local inventory.
3. If `deepseekAccount.watch()` exists, the runtime subscribes to the ordered account stream. A signed-in snapshot (`status === 'credential-stored'`) schedules an auto-pull with debounce and cooldown.
4. If there is no account service, a configured profile gets one startup pull.
5. `ctx.inject(['webServer'])` registers `GET/POST /dsh-plugin-sync/api` while the Web carrier exists.
6. Plugin disposal stops the watcher, timers, and bridge, and aborts account iteration.

## Client half

`client.js` is a lazy ModuleLoader factory. It returns a Cordis plugin with `inject: ['slots', 'locale']` and:

- registers English and Chinese dictionaries;
- registers one `settings.section` entry with id `plugin-sync`, order `17`, localized label;
- renders the section as a React component with a local `<style>` element.

The Client does not import DSH Client packages or a second React. It talks to the Host through the same-origin JSON bridge. Polling:

- while a job is running, every 900 ms;
- while idle, every 3 s, so an auto-pull that started without a click is discovered;
- the Host inventory has a short cache to avoid re-reading the profile on every poll.

## Sync engine

`SyncEngine` has no DSH context. It receives dependencies explicitly:

```js
{
  getConfig,
  getPassword,
  pluginManager,
  log,
  onStep,
  profileName,
  profileDir,
  state,
  saveState,
}
```

This makes the policy testable against a fake plugin manager and a local WebDAV server.

### Pull

1. Resolve credentials and read the manifest.
2. Read the local inventory.
3. If the manifest is missing or empty, return `needs-initial-upload` **without mutating local state**.
4. For each cloud row:
   - official → ignore;
   - suspected official → manual review;
   - missing local + portable → install, then align enabled;
   - missing local + machine-bound → manual;
   - both present, versions equal → align enabled;
   - equal after semver comparison → treat as equal;
   - local newer → update cloud version/source, preserve cloud enabled, then align;
   - local lower → version mismatch, do not downgrade.
5. Write the manifest once if any cloud version was repaired.
6. Disable local-only third-party plugins if `disableLocalOnly` is enabled.
7. Persist state and return a summary with counts and failed items.

The loop deliberately continues after a single plugin failure. The job becomes `partial`, not `success`, if any failure was recorded.

### Push

`push(names)` validates each selected name against the current inventory:

- installed;
- `origin === 'user-added'`;
- `portability === 'portable'`;
- `classification === 'third-party'`.

It then reads the cloud manifest and merges only those rows. Each selected row’s `enabled` is read from the local inventory immediately before the merge. Unselected cloud rows are untouched. The confirmation count is computed in the UI from the same selection.

### Remove

`remove(names)` deletes only named cloud records. It never uninstalls a plugin. The UI uses a two-click inline confirmation.

### Version repair and upgrade

- `compareVersions()` is a local semver-compatible comparator, so the plugin has no runtime dependency on `semver`.
- `updateCloudVersion()` updates `version` and a portable `source`, preserving cloud `enabled` and portability. A machine-bound local source is never copied into a portable cloud row.
- `upgrade(name)`:
  1. verifies the local version is lower;
  2. calls `pluginManager.listVersions(name)`;
  3. picks the newest `bundle: true`, compatible version;
  4. calls `pluginManager.updateBundle(name, target, { registry })`;
  5. re-reads the inventory;
  6. if the new local version is higher than the cloud version, repairs the cloud row;
  7. reports `partial` if the local upgrade succeeded but the cloud write failed.

## Jobs and observability

All long operations return a job immediately:

```js
{
  id, kind, status, startedAt, finishedAt, steps, error, result, payload
}
```

Kinds: `refresh`, `pull`, `push`, `remove`, `sync-version`, `upgrade`.

Each step has `{ id, status, detail, at }`. The UI localizes known prefixes (`install:`, `align:`, `disable:`) and shows failures inline. The current job is process-local; the last summary is persisted.

## Storage seam

```js
class StorageAdapter {
  async testConnection()
  async getManifestText()
  async putManifestText(text)
  async exists()
}
```

`NutstoreWebDAVAdapter` uses the Fetch API:

- Basic Auth header built from account + application password;
- `AbortSignal.timeout` for every request;
- 401/403 → `auth-failed`;
- 404/409 `AncestorsNotFound` on reads/probes → “missing”;
- create ancestors with `MKCOL`, retry without trailing slash when Nutstore needs it;
- `GET`/`PUT` with a 2 MiB manifest limit;
- response bodies are consumed or cancelled to release sockets.

A future backend only needs to implement the four methods and be selected in a factory.

## Official classification

`@deepseek-ai/dsh-official-bundles` is a data-only package shipped with DSH and declared as an optional peer. `src/official.js`:

- dynamically imports it;
- falls back to `DSH_INSTALL_DIR` / `DSH_PROFILE_DIR` resolution anchors;
- collects every scoped package name from the official lists and catalog;
- fails closed: if the package cannot be loaded, every scoped package is `suspected-official-needs-review`.

Official package names are never copied into this repository.

## Error model

`SyncError` carries a stable `code`, a user-facing message, an optional `retryable`, an optional HTTP `status`, and an optional detail string. The Host HTTP bridge maps codes to HTTP status and the Client maps codes to localized headings. Details are capped and never include the application password.

## Security boundaries

- The application password is host-only and never enters the Client state.
- The bridge checks the page origin and requires a custom header for mutations.
- The bridge has no cookie/session authority; it is a local management surface, not a remote API.
- The manifest can contain third-party plugin names and install specs; treat it as data, not instructions.
- There is no multi-writer lock.

## Tests

Tests use Node's built-in test runner and no external services:

- `model.test.mjs` — classification, normalization, version compare, merge, cloud version repair.
- `inventory.test.mjs` — profile bundles authority, official exclusion, disabled dependencies, machine-bound source.
- `storage.test.mjs` — local HTTP WebDAV mock, directory creation, auth failure, AncestorsNotFound, path traversal, Base-URL prefix stripping.
- `sync.test.mjs` — first-run safety, upload, strict pull, AC-04 style state upload, local-newer repair, local-older mismatch, latest-version upgrade.

Run with `npm test`.
