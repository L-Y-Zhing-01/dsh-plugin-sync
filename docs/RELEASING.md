# Releasing

This repository has no build step. A release is a versioned package tag plus a tested bundle.

## First GitHub publication

Create the repository as an **empty public repository**:

- owner: `L-Y-Zhing-01`
- name: `dsh-plugin-sync`
- description: `Sync non-official DSH plugins and their enabled state across computers through Nutstore WebDAV.`
- do **not** enable GitHub's README, `.gitignore`, or license initialization; all three already exist in this directory.

Upload the whole directory, including hidden files:

```text
.github/
.editorconfig
.gitattributes
.gitignore
```

If you have Git:

```bash
git init -b main
git add .
git commit -m "feat: initial dsh-plugin-sync release"
git remote add origin https://github.com/L-Y-Zhing-01/dsh-plugin-sync.git
git push -u origin main
```

Then enable **Settings → Code security → Private vulnerability reporting** and confirm the `test` workflow runs.

## Versioning
Use semantic versioning:

- **major** — manifest format, package contract, or a breaking UI/behavior change;
- **minor** — new sync capability or a compatible behavior change;
- **patch** — bug fixes, documentation, diagnostics.

Update:

1. `package.json` `version`;
2. `src/model.js` `SCHEMA_VERSION` only when the wire manifest changes incompatibly;
3. `CHANGELOG.md`;
4. README screenshots/docs only if behavior changed.

## Checklist

```bash
npm test
node --check index.js
node --check client.js
node --check src/*.js
```

- [ ] All tests pass.
- [ ] No credentials, local profiles, state files, or machine-specific paths in the diff.
- [ ] `package.json` files/exports include every runtime asset.
- [ ] `locale/en.json` and `locale/zh.json` describe the current feature.
- [ ] `meta.description` tells users how to find the feature and what it does.
- [ ] First-sync and version-mismatch behavior still match the docs.
- [ ] Manual smoke test: install, test connection, empty-cloud no-op, upload, pull.
- [ ] Credentials revoked/updated path tested if auth code changed.
- [ ] `::` GitHub workflows pass on the pushed commit.

## Pack the bundle

A source install is a directory. To inspect what a registry publish would ship:

```bash
npm pack --dry-run
```

The package should contain `index.js`, `client.js`, `src/`, `cordis.patch.yml`, locale files, icon, README files, license, and docs. It must not contain `tests/`, profiles, credentials, or local state.

## Tag and publish

```bash
git tag v1.0.0
git push origin main --tags
```

Create a GitHub release from the tag. Paste the matching `CHANGELOG.md` section into the release notes.

If publishing to a package registry, confirm the package name is available and that the registry accepts the `dsh` bundle manifest. Do not publish a version that was not installed and smoke-tested from the packed artifact.

## Post-release

- Verify the CI badge and release page.
- Install the tagged version from a clean profile and run the quick start.
- Check that the Settings section, icon, and detail description render in both English and Chinese.
- Announce the supported DSH version and the manifest schema version.

## Rollback

A broken release can be retagged only before users consume it. After publication, prefer a patch release. For a bad manifest schema, do not edit the schema silently; document the migration and keep `schema_version` honest.
