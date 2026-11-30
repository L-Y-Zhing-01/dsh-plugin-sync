# Security policy

## Supported versions

Security fixes are applied to the latest published minor line. The manifest schema version is independent of the package version.

## Reporting a vulnerability

**Do not open a public issue for a vulnerability.**

Use GitHub's private vulnerability reporting:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Include the affected version, DSH version, OS, reproduction steps, impact, and any suggested fix.

If private reporting is unavailable, contact the maintainer through the repository profile before disclosing details publicly. Do not include real application passwords, account tokens, or complete credential files.

## Scope

In scope:

- leakage of the Nutstore application password through the Client, logs, errors, state file, or manifest;
- unauthorized mutation through `/dsh-plugin-sync/api`;
- path traversal or writing outside the configured WebDAV base;
- arbitrary local file access or code execution from a crafted manifest;
- installing a package whose name/version does not match the manifest row;
- cross-origin or CSRF-style access to the settings bridge.

Out of scope:

- a compromised DSH installation or a malicious local process running as the same OS user;
- the fact that DSH's credential file is plain-text YAML (documented limitation);
- a malicious Nutstore account or a WebDAV server that serves a malicious manifest (the manifest is user data; protect the account);
- network attackers when the user configures a plain-HTTP WebDAV URL;
- data loss caused by two machines writing the manifest concurrently.

## Security model

- The application password is a DSH credential record. It is read on the Host only and is never returned to the Client.
- The settings bridge rejects a browser `Origin` that is not the DSH page origin; requests without an `Origin` are treated as local. Mutations require `Content-Type: application/json` and `X-DSH-Plugin-Sync: 1`.
- WebDAV uses HTTP Basic Auth over HTTPS with the default Nutstore endpoint.
- The local state file contains no secrets.
- The manifest contains plugin metadata only: name, version, source, portability, origin, and enabled state.
- Official classification fails closed when the official data package is unavailable.
- Install requests include the manifest row’s expected package name/version where available.

## Operational guidance

- Generate a dedicated Nutstore application password for this plugin.
- Revoke it from Nutstore immediately if a device is lost.
- Do not put the password in the profile patch, environment file, README, or issue.
- Treat a synced manifest as executable supply-chain input: anyone who can edit it can choose which package specs other machines install. Protect the Nutstore account with a strong password and two-factor authentication.
- Use a private WebDAV path if your provider supports it.
- Keep DSH and the plugin updated.

## Disclosure

The maintainer will acknowledge a private report, investigate, and coordinate a fix and disclosure. Please allow reasonable time before publishing details.
