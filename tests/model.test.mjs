import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SCHEMA_VERSION,
  compareVersions,
  diffPlugins,
  emptyManifest,
  mergeCloudEntries,
  normalizeManifest,
  removeCloudEntries,
  sourceFromSpec,
  toCloudEntry,
  updateCloudVersion,
} from '../src/model.js'
import {
  __setOfficialNamesForTest,
  classifyPlugin,
  collectOfficialNames,
} from '../src/official.js'

test('scope alone is never enough to call a package official', () => {
  __setOfficialNamesForTest([])
  assert.equal(classifyPlugin('dsh-free-search'), 'third-party')
  assert.equal(classifyPlugin('@deepseek-ai/dsh-base'), 'suspected-official-needs-review')
  assert.equal(classifyPlugin('@someone-else/dsh-base'), 'third-party')
})

test('a scoped package in any official list is official', () => {
  __setOfficialNamesForTest([
    '@deepseek-ai/dsh-base',
    '@deepseek-ai/dsh-experimental-session-search',
  ])
  assert.equal(classifyPlugin('@deepseek-ai/dsh-base'), 'official')
  assert.equal(classifyPlugin('@deepseek-ai/dsh-experimental-session-search'), 'official')
  assert.equal(classifyPlugin('@deepseek-ai/dsh-not-listed'), 'suspected-official-needs-review')
})

test('official names are collected from templates, sets, arrays, and the catalog', () => {
  const names = collectOfficialNames({
    PROFILE_TEMPLATES: {
      web: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] },
    },
    OPTIONAL_BUNDLES: ['@deepseek-ai/dsh-experimental-terminal-bundle'],
    PROTECTED_PLUGINS: new Set(['@deepseek-ai/dsh-plugin-manager']),
    OFFICIAL_ON_DEMAND_CATALOG: [{ packageName: '@deepseek-ai/dsh-subagent-codex', meta: { title: 'x' } }],
  })
  assert.deepEqual([...names].sort(), [
    '@deepseek-ai/dsh-base',
    '@deepseek-ai/dsh-experimental-terminal-bundle',
    '@deepseek-ai/dsh-plugin-manager',
    '@deepseek-ai/dsh-subagent-codex',
    '@deepseek-ai/dsh-web-app',
  ])
})

test('source classification keeps local paths and tarballs machine-bound', () => {
  assert.equal(sourceFromSpec('file:C:\\work\\plugin', 'x', '1.0.0').type, 'local')
  assert.equal(sourceFromSpec('https://example.com/p.tgz', 'x', '1.0.0').type, 'tarball')
  assert.equal(sourceFromSpec('github:owner/repo', 'x', '1.0.0').type, 'github')
  assert.deepEqual(sourceFromSpec('^1.2.0', 'dsh-a', '1.2.3'), { type: 'npm', spec: 'dsh-a@1.2.3' })
})

test('manifest normalization drops malformed rows and validates schema', () => {
  const { manifest, warnings } = normalizeManifest({
    schema_version: 1,
    updated_at: '2026-01-01T00:00:00.000Z',
    profile_hint: 'desktop',
    plugins: [
      { name: 'dsh-a', version: '1.0.0', source: { type: 'npm', spec: 'dsh-a@1.0.0' }, enabled: false },
      { name: 'dsh-a', version: '2.0.0', enabled: true },
      { version: '3.0.0' },
      { name: 'dsh-bundled', origin: 'bundled', enabled: true },
    ],
  }, 'fallback')
  assert.equal(manifest.schema_version, SCHEMA_VERSION)
  assert.equal(manifest.plugins.length, 1)
  assert.equal(manifest.plugins[0].enabled, false)
  assert.equal(manifest.plugins[0].portability, 'portable')
  assert.ok(warnings.some(warning => warning.includes('Duplicate')))
  assert.ok(warnings.some(warning => warning.includes('bundled')))
  assert.throws(() => normalizeManifest({ schema_version: 2, plugins: [] }), error => error.code === 'unsupported-schema')
})

test('merge updates selected rows and preserves unselected cloud records', () => {
  const cloud = emptyManifest('desktop')
  cloud.plugins = [{
    name: 'old',
    version: '0.1.0',
    source: { type: 'npm', spec: 'old@0.1.0' },
    origin: 'user-added',
    portability: 'portable',
    enabled: false,
  }]
  cloud.updated_at = '2026-01-01T00:00:00.000Z'
  const local = {
    name: 'dsh-a',
    version: '1.2.3',
    source: { type: 'npm', spec: 'dsh-a@1.2.3' },
    origin: 'user-added',
    portability: 'portable',
    enabled: true,
    classification: 'third-party',
    selected: true,
    installed: true,
  }
  const result = mergeCloudEntries(cloud, [local], 'desktop', '2026-02-02T00:00:00.000Z')
  assert.deepEqual(result.added, ['dsh-a'])
  assert.deepEqual(result.updated, [])
  assert.equal(result.manifest.plugins.length, 2)
  assert.equal(result.manifest.plugins.find(plugin => plugin.name === 'old').enabled, false)
  assert.equal(result.manifest.plugins.find(plugin => plugin.name === 'dsh-a').enabled, true)
  assert.equal(toCloudEntry(local).enabled, true)

  const removed = removeCloudEntries(result.manifest, ['old'], '2026-03-03T00:00:00.000Z')
  assert.deepEqual(removed.removed, ['old'])
  assert.deepEqual(removed.manifest.plugins.map(plugin => plugin.name), ['dsh-a'])
})

test('version differences are reported, never turned into an automatic upgrade', () => {
  const local = [{
    name: 'dsh-a',
    version: '1.0.0',
    source: { type: 'npm', spec: 'dsh-a@1.0.0' },
    origin: 'user-added',
    portability: 'portable',
    enabled: true,
    classification: 'third-party',
    selected: true,
    installed: true,
  }]
  const cloud = [{
    name: 'dsh-a',
    version: '2.0.0',
    source: { type: 'npm', spec: 'dsh-a@2.0.0' },
    origin: 'user-added',
    portability: 'portable',
    enabled: true,
  }]
  const rows = diffPlugins(local, cloud, () => 'third-party')
  assert.equal(rows[0].status, 'version-mismatch')
  assert.equal(rows[0].local.version, '1.0.0')
  assert.equal(rows[0].cloud.version, '2.0.0')
})

test('version comparison handles prerelease ordering', () => {
  assert.equal(compareVersions('1.2.3', '1.2.4'), -1)
  assert.equal(compareVersions('1.2.4', '1.2.3'), 1)
  assert.equal(compareVersions('1.2.3', '1.2.3+build.1'), 0)
  assert.equal(compareVersions('1.2.3-rc.1', '1.2.3'), -1)
  assert.equal(compareVersions('1.2.3-rc.2', '1.2.3-rc.10'), -1)
  assert.equal(compareVersions('v1.2.3', '1.2.3'), 0)
  assert.equal(compareVersions('not-a-version', '1.2.3'), null)
})

test('updating a cloud version preserves cloud enablement and does not copy a machine-bound source', () => {
  const manifest = emptyManifest('desktop')
  manifest.plugins = [{
    name: 'dsh-a',
    version: '1.0.0',
    source: { type: 'npm', spec: 'dsh-a@1.0.0' },
    origin: 'user-added',
    portability: 'portable',
    enabled: false,
  }]
  const local = {
    name: 'dsh-a',
    version: '2.0.0',
    source: { type: 'local', spec: 'file:C:\\local\\dsh-a' },
    origin: 'user-added',
    portability: 'machine-bound',
    enabled: true,
    classification: 'third-party',
    selected: true,
    installed: true,
  }
  const updated = updateCloudVersion(manifest, local, '2026-01-01T00:00:00.000Z')
  assert.equal(updated.entry.version, '2.0.0')
  assert.equal(updated.entry.enabled, false)
  assert.deepEqual(updated.entry.source, { type: 'npm', spec: 'dsh-a@1.0.0' })
  assert.equal(updated.entry.portability, 'portable')
})
