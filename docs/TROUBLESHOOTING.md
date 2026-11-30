# Troubleshooting

Start with **Settings → Plugin sync**. The connection card, job panel, error details, and last-sync summary usually name the failing stage.

## Authentication

### “Nutstore authentication failed” / HTTP 401 or 403

- Confirm the account is the Nutstore account email, not a display name.
- Confirm the password is a **Nutstore application password**, not the login password.
- Regenerate the application password in **Account information → Security options → Third-party app management**.
- Save the new password in the plugin, then retry.
- A revoked application password stops working immediately; the old value is not cached by this plugin.

The UI provides **Update application password** in the auth error and **Clear application password** in the connection card.

### No password configured

The first-sync guide can appear before the connection is ready. Upload/pull actions are disabled until both an account and a password are configured.

## WebDAV

### `AncestorsNotFound`

Older builds treated only HTTP 404 as “missing”. Nutstore can answer a read of a file whose parent collection does not exist with:

```xml
<d:error xmlns:d="DAV:" xmlns:s="http://ns.jianguoyun.com">
  <s:exception>AncestorsNotFound</s:exception>
  <s:message>The ancestors of this location does not found</s:message>
</d:error>
```

Current builds:

- treat 409 `AncestorsNotFound` as “manifest missing” for `GET`/`PROPFIND`;
- create missing ancestors with `MKCOL`;
- retry `MKCOL` without a trailing slash when the server needs that spelling;
- strip a redundant `/dav/` prefix if the manifest path repeats the server base path.

If it still fails:

1. Check the server URL is exactly `https://dav.jianguoyun.com/dav/` for Nutstore.
2. Check the manifest path is `/dsh-plugin-sync/dsh-plugin-sync.json`, not `/dav/dsh-plugin-sync/dsh-plugin-sync.json`.
3. Run **Test connection** again and read the error detail.
4. Verify the Nutstore account has not hit a quota or permission restriction.

### Network unreachable / timeout

- Check the network, proxy, VPN, and DNS.
- Increase `requestTimeoutMs` in the plugin config if the network is slow.
- Retry from the job panel; a failed job keeps its retry payload.

### Manifest invalid

The Host reports `manifest-invalid` or `unsupported-schema` and does not overwrite the file. Back up or repair `dsh-plugin-sync.json` in Nutstore:

- the root must be a JSON object;
- `schema_version` must be `1`;
- `plugins` must be an array;
- malformed rows are dropped with warnings, but an invalid root is a hard error.

## First sync

### The first-sync guide appears

This is expected when the manifest is missing, empty, or has not been fetched successfully. It is a safety state:

- nothing is installed or disabled;
- select local plugins and confirm the inline upload;
- after the manifest has at least one row, normal strict alignment begins.

### Upload is disabled

Upload requires a saved account and credential plus a completed cloud fetch. Save the connection first. The upload button also requires at least one selected local-only plugin.

### A local plugin disappeared after a pull

It was probably **disabled**, not uninstalled. Look under **Installed here, not recorded** or DSH **Plugins**; re-enable it, or upload it to the cloud. After the first sync, local-only plugins are disabled unless `disableLocalOnly` is off.

## Versions

### Local version is higher

A pull repairs the cloud `version` automatically. The cloud row also has **Update cloud version**. The cloud `enabled` value is preserved.

### Local version is lower

The row shows **Version mismatch** and **Upgrade to latest**. The action updates to the newest compatible **published** version, not the cloud manifest version. After upgrade, the plugin repairs the cloud row if the installed version is higher.

If the registry has no newer compatible version, the action reports `no-newer-version`. If the latest published version is still lower than the cloud version, the mismatch remains and is shown again.

### Upgrade installed but DSH still runs the old code

Restart the DSH profile. Host plugins cannot always be replaced live.

## Installation

### Installed plugin does not load

- Restart the DSH profile.
- Check **Plugins** for a failed row and its diagnostic.
- Confirm the installed version satisfies the DSH runtime.
- If the bundle was installed from a local directory, moving that directory breaks the `link:` dependency.

### The plugin itself is not installed on the new machine

The sync manifest cannot install `dsh-plugin-sync` because the plugin has to run before it can read the manifest. Install it once by path or from the package source, then configure the same account and application password.

## UI

### Settings → Plugin sync is missing

- Confirm the bundle is enabled and the profile restarted.
- The Client module is Web-only; a headless profile has no settings page.
- Refresh the page after replacing `client.js`.
- Check the browser/Host console for a slot registration failure.

### A job is stuck

The Host keeps one job at a time. If a network call is in progress, wait for its timeout, then retry. If the page was refreshed, the job object is gone but the last summary is persisted; trigger the action again.

## Logs and state

Useful paths:

```text
<DSH_HOME>/plugin-sync/state-<profile>.json
<DSH_HOME>/.credentials.yaml
```

The state file contains no secrets. The credential file does, and it is plain-text YAML.

Host diagnostics are prefixed with `[plugin-sync]`. They never include the application password. Avoid pasting credential-file contents into issues; redact account IDs and tokens.

## Diagnostics to include in a bug report

- DSH version and OS.
- Plugin version.
- The failing action (test, pull, push, upgrade, remove).
- The numeric HTTP status and error code, with secrets redacted.
- Whether the manifest existed before the action.
- Whether the account was configured with an application password.
- Relevant `[plugin-sync]` log lines.
