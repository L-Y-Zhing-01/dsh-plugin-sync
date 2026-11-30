# dsh-sync-alan

[![test](https://github.com/L-Y-Zhing-01/dsh-sync-alan/actions/workflows/test.yml/badge.svg)](https://github.com/L-Y-Zhing-01/dsh-sync-alan/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Sync **non-official DeepSeek Harness (DSH) plugins** and their enabled state across computers through a Nutstore WebDAV manifest.

English | [简体中文](README.zh.md)

`dsh-sync-alan` is a DSH bundle with a Host plugin and a **Settings → Plugin sync** page. It records the third-party plugins installed in a profile, installs missing portable plugins on another machine, and uses the cloud manifest as the authority for whether each plugin is enabled.

> Renamed from `dsh-plugin-sync`. The manifest path, credential key, HTTP bridge, and state directory keep the `dsh-plugin-sync` namespace so an existing cloud manifest, saved application password, and profile configuration keep working. Remove the old bundle before installing this one.

## Why

After moving to another computer, a DSH user normally has to find each community plugin again, reinstall it, and remember which ones were disabled. This plugin keeps that state in one small JSON file on Nutstore WebDAV:

- No manual “search, install, restart, repeat” loop for npm/GitHub plugins.
- Disabled stays disabled, and **disabled is not uninstalled**.
- Official bundles are excluded through the installation’s own authoritative lists.
- Local-only plugins are visible before they are disabled or uploaded.
- The first sync never mass-disables a machine with an existing local plugin set.

## Requirements

- DeepSeek Harness with plugin bundles (`dsh >= 0.2.0`).
- Node.js 18.17+ for the bundled tests and WebDAV client.
- A Nutstore account and a **Nutstore application password**.
- The plugin itself must be installed before it can bootstrap other plugins.

## Install

From the DSH UI, open **Plugins → Add plugin** and choose this directory, or run the equivalent plugin-manager action:

```text
plugin_manager install_bundle target="<absolute-path-to-dsh-sync-alan>"
```

Restart the DSH profile after installation so the Host and Client halves are fully loaded.

## Quick start

1. In Nutstore, open **Account information → Security options → Third-party app management** and generate an application password. Do not use your Nutstore login password.
2. Open **Settings → Plugin sync** in DSH.
3. Keep the default WebDAV server `https://dav.jianguoyun.com/dav/`, enter the Nutstore account email and the application password, and keep the default manifest path `/dsh-plugin-sync/dsh-plugin-sync.json`.
4. Select **Test connection**, then **Save connection**. The first test creates the `dsh-plugin-sync/` collection with `MKCOL` when it does not exist.
5. If the cloud manifest is empty, use the first-sync guide: select local plugins, confirm the inline “add/update N plugins” prompt, and upload.
6. On the other computer, install this plugin, configure the same account and application password, and let the post-sign-in pull run. Restart the profile if a newly installed plugin needs it.

The app password is stored in the DSH credential store, not in the plugin configuration. The default credential file is a plain-text YAML file (`~/.dsh/.credentials.yaml`), protected only by OS file permissions. Generate a dedicated application password for this plugin so you can revoke it independently.

## What gets synchronized

The manifest is a small JSON document:

```json
{
  "schema_version": 1,
  "updated_at": "2026-11-30T06:30:00.000Z",
  "profile_hint": "desktop",
  "plugins": [
    {
      "name": "dsh-free-search",
      "version": "0.9.88",
      "source": { "type": "npm", "spec": "dsh-free-search@0.9.88" },
      "origin": "user-added",
      "portability": "portable",
      "enabled": true
    }
  ]
}
```

- `enabled` is written from the local state on upload and applied to the target machine on pull. A pull never overwrites the cloud value with the local value.
- `origin` is `user-added` or `bundled`; bundled rows are ignored by readers.
- `portability` is `machine-bound` for local paths and tarballs, and `portable` for npm and GitHub sources. Machine-bound rows are never installed automatically or uploaded for another machine.
- `schema_version` is currently `1`. Unknown versions fail with an explicit error instead of guessing.

See [docs/CONFIGURATION.md](docs/CONFIGURATION.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full contract.

## Sync decisions

### Pull and align

| Situation | Action |
|---|---|
| Cloud has it, local does not, portable | Install with `pluginManager.installBundle(spec, { enabled, saveExact, expected })`, then apply the cloud `enabled` state |
| Cloud has it, local does not, machine-bound | Show **Manual handling**; do not install |
| Both have it, versions equal | Apply cloud `enabled` with `pluginManager.setBundleEnabled` |
| Both have it, local version is higher | Update the cloud `version` and portable `source`, preserve cloud `enabled`, then align enablement |
| Both have it, local version is lower | Mark **Version mismatch**; never downgrade or auto-upgrade to the cloud version |
| Local has it, cloud does not | After the first sync, disable but keep it installed, unless `disableLocalOnly` is off |
| Scoped `@deepseek-ai/` but not in any official list | Grey **Needs manual review**; no automatic upload, install, or disable |

### Version handling

- Versions are compared with a semver-compatible comparator (`1.2.3`, `v1.2.3`, prereleases, build metadata).
- If the local version is **higher**, the cloud row is repaired automatically during a pull. The cloud `enabled` value is preserved.
- If the local version is **lower**, the row shows both versions and an **Upgrade to latest** action. That action calls `pluginManager.listVersions()` and `pluginManager.updateBundle()` with the newest compatible **published** version, never the cloud manifest’s version.
- If the latest published version is still lower than the cloud version, the mismatch remains visible; the plugin does not pretend it was resolved.

### First sync

When the cloud manifest is missing or empty, or has never been successfully fetched:

- nothing is installed, enabled, disabled, or overwritten;
- local-only plugins remain enabled;
- the UI offers the first-sync guide and an explicit upload confirmation.

This is intentionally different from later pulls, where the cloud is the enablement authority.

### Upload and removal

- Only `user-added + portable + third-party + no cloud row` plugins enter the upload checklist.
- The confirmation says exactly how many plugins will be added or updated.
- Upload writes each selected plugin’s current local `enabled` value.
- Unselected local plugins are not included; existing cloud rows are preserved.
- A plugin already recorded with the same version gets a **Upload state** action after its local enablement changes.
- **Remove from cloud** is a separate explicit action and never uninstalls anything locally.

## Official plugin classification

The code does not keep a copy of the official package list. It performs two-stage validation:

1. A package not starting with `@deepseek-ai/` is `third-party`.
2. A scoped package is compared against the union of the lists exported by the direct dependency `@deepseek-ai/dsh-official-bundles`:
   `PROFILE_TEMPLATES`, `DEFAULT_PROFILE_BUNDLES`, `OPTIONAL_BUNDLES`, `PROTECTED_PLUGINS`, `HIDDEN_BUNDLES`, `ON_DEMAND_BUNDLES`, `RETIRED_BUNDLES`, plus `CONNECTOR_BUNDLES`, `EXTENSION_BUNDLES`, `MORE_BUNDLES`, `EXPERIMENTAL_BUNDLES`, and `OFFICIAL_ON_DEMAND_CATALOG` when present.
3. A hit is `official`; a scope match without a hit — or an unavailable official package — is `suspected-official-needs-review`.

The suspected state is deliberately fail-closed. It never enters automatic upload, install, or disable paths.

## Security and privacy

- The WebDAV password is stored as a DSH credential record (`dsh-plugin-sync/nutstore-app-password` by default), not in `package.json`, the profile patch, the manifest, or logs.
- The client never receives the application password. It receives only a `configured` boolean.
- The settings bridge rejects browser requests whose `Origin` is not the DSH page origin; mutations also require JSON and `X-DSH-Plugin-Sync: 1`. It is a local management surface, not an authenticated remote API.
- The manifest contains plugin names, versions, sources, portability, origin, and enabled state. It does **not** contain plugin configuration, API keys, model settings, or local absolute paths for portable sources.
- The DSH credential file is plain-text YAML. A local process running as your OS user, including an agent tool process, is not isolated from it by this plugin.
- WebDAV traffic is protected by HTTPS with the default server. If you configure a plain-HTTP endpoint, Basic Auth credentials are only as safe as that network.
- There is no ETag-based multi-writer lock. Avoid concurrent uploads from two machines at the same instant. See [SECURITY.md](SECURITY.md).

## Settings UI

**Settings → Plugin sync** provides:

- Nutstore connection fields, connection test, save, and application-password clearing.
- Sync behavior switches: auto pull, auto install, disable local-only, align cloud enablement.
- A first-sync guide.
- Cloud-recorded rows with name, version, status, enabled toggle, portability, version actions, and explicit removal.
- Local-only rows with checkboxes only for uploadable plugins.
- Status badges for synced, local-only, cloud-only, version mismatch, manual handling, and needs-review.
- Inline job progress, step results, error details, retry, and last-sync time.

All confirmations are inline; no modal blocks automatic sync. Newly installed plugins show a restart note when appropriate.

## Limitations

- Plugin-specific settings, API keys, and model choices are not migrated.
- Installed plugins are never upgraded automatically; lower versions require the explicit latest-version action.
- Local paths and tarballs are machine-bound.
- The plugin cannot install itself; bootstrap it once on each new machine.
- A profile restart may be required after installing a Host plugin.
- No multi-writer conflict resolution.
- The settings UI is Web-only; headless profiles can still sync through the Host service and account trigger.

## Development

No build step is required: the bundle is plain ESM, and `client.js` is the browser module. Run:

```bash
npm test
```

The suite covers official classification, manifest normalization and merging, local inventory, WebDAV operations including Nutstore’s `AncestorsNotFound` behavior, first-sync safety, enablement alignment, version repair/upgrade, and AC-04-style state uploads.

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for architecture, test strategy, and adding a storage backend.

## Documentation

- [Configuration](docs/CONFIGURATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Development](docs/DEVELOPMENT.md)
- [Releasing](docs/RELEASING.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE) © 2026 L-Y-Zhing-01
