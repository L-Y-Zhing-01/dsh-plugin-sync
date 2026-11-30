# Configuration

`dsh-sync-alan` has two separate kinds of state:

1. **Plugin configuration** — connection address, account, manifest path, and behavior switches. It is stored through DSH's config editor in the active profile patch.
2. **Secret** — the Nutstore application password. It is stored in the DSH credential store, never in the configuration.

Wire identifiers keep the original `dsh-plugin-sync` namespace after the package was renamed to `dsh-sync-alan`: the default manifest path, credential key prefix, HTTP bridge path and header, and state directory are unchanged, so existing manifests, credentials, and saved settings keep working.

The settings page is the recommended interface. The fields below are also accepted when composing the profile by hand.

## Config schema

The exported Schemastery schema is `Config` in [`src/config.js`](../src/config.js). Every field is `.volatile()` so the settings page can save it without restarting the plugin; the runtime reads the live values with `get()`.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `serverUrl` | string | `https://dav.jianguoyun.com/dav/` | Nutstore WebDAV base URL. Must use HTTP or HTTPS. Credentials in the URL are rejected. |
| `account` | string | `""` | Nutstore account, usually the account email. |
| `manifestPath` | string | `/dsh-plugin-sync/dsh-plugin-sync.json` | Manifest path relative to the WebDAV base URL. A leading `/dav/` that repeats the server path is stripped automatically. |
| `credentialKey` | string | `dsh-plugin-sync/nutstore-app-password` | Credential-store record key for the application password. Must match `dsh-plugin-sync/<id>`. |
| `autoPull` | boolean | `true` | Pull after DSH sign-in and on plugin startup. |
| `autoInstall` | boolean | `true` | Install cloud-only portable plugins automatically. |
| `disableLocalOnly` | boolean | `true` | After the first sync, disable local-only third-party plugins while keeping them installed. |
| `alignEnabled` | boolean | `true` | Apply the cloud `enabled` value to installed plugins with the same version. |
| `requestTimeoutMs` | number | `30000` | WebDAV request timeout, clamped to 3–120 seconds. |

## Example profile patch

A hand-written override may look like this:

```yaml
- id: plugin-sync
  name: dsh-sync-alan
  config:
    serverUrl: https://dav.jianguoyun.com/dav/
    account: name@example.com
    manifestPath: /dsh-plugin-sync/dsh-plugin-sync.json
    autoPull: true
    autoInstall: true
    disableLocalOnly: true
    alignEnabled: true
    requestTimeoutMs: 30000
```

Do not put the application password in this file. Save it through **Settings → Plugin sync** or the DSH credential API.

## Application password

Generate the password in Nutstore:

**Account information → Security options → Third-party app management → Generate application password**

Use that password, not the Nutstore login password. Revoking the application password invalidates it immediately on every configured device.

The plugin stores it as an `api-key` record:

```text
dsh-plugin-sync/nutstore-app-password
```

The record can be changed or removed from the settings page:

- **Save connection** with a new password replaces the record.
- **Clear application password** removes it.
- The Host never returns the password to the Client; the UI only receives `configured` and `writable`.

### Where the credential file lives

The default DSH credential file is:

```text
<DSH_HOME>/.credentials.yaml
```

`DSH_HOME` defaults to `~/.dsh`. The file is plain-text YAML and protected only by OS file permissions. A local process running as the same OS user can read it; DSH cannot isolate the agent tools from it. Use a dedicated application password so it can be revoked independently.

## Manifest path and WebDAV behavior

The WebDAV base URL and manifest path are resolved as:

```text
https://dav.jianguoyun.com/dav/  +  /dsh-plugin-sync/dsh-plugin-sync.json
= https://dav.jianguoyun.com/dav/dsh-plugin-sync/dsh-plugin-sync.json
```

The adapter implements:

- `PROPFIND` — check the collection or manifest.
- `MKCOL` — create the manifest’s parent collection and missing ancestors.
- `GET` — read the manifest.
- `PUT` — write the manifest.

It uses HTTP Basic authentication. Nutstore may report a missing parent collection as **409 AncestorsNotFound** instead of 404; the adapter treats that as “missing” for reads, creates ancestors, and retries `MKCOL` without a trailing slash when necessary.

The manifest is written with a two-space JSON indentation and a final newline. There is no ETag lock; avoid concurrent writes from two machines.

## Local state

The plugin writes a non-secret state file:

```text
<DSH_HOME>/plugin-sync/state-<profile>.json
```

It contains:

- `lastSync` — last result summary.
- `cloud` — cached manifest and fetch time.
- `initialSyncDone` — informational flag; empty-cloud safety is based on the actual manifest.

The state file never contains the application password.

## Credentials and profiles

`credentialKey` is deliberately a DSH credential record, not a plain config string. If you change the key, enter the password again so the new record is populated. The old record is not deleted automatically.

## Resetting

To start over:

1. Open **Settings → Plugin sync** and clear the application password.
2. Remove or rename the WebDAV manifest (`dsh-plugin-sync.json`) in Nutstore.
3. Delete the local state file if you want to discard the cached last-sync view.
4. Optionally remove the plugin config row from the profile patch.

Deleting the state file does not uninstall plugins or remove the cloud manifest.

## Manual actions exposed by the Host bridge

The Client calls a same-origin JSON endpoint:

- `GET /dsh-plugin-sync/api` — read state.
- `POST /dsh-plugin-sync/api` — actions:
  `save-connection`, `save-options`, `test-connection`, `refresh`, `pull`, `push`, `remove`, `sync-version`, `upgrade`, `set-enabled`, `clear-password`.

The endpoint rejects a browser `Origin` that is not the DSH page origin. Requests without an `Origin` are treated as local. Mutations require `Content-Type: application/json` and `X-DSH-Plugin-Sync: 1`.
